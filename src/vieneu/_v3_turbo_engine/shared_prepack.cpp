// Optional bridge for the two FP32 CPU graphs. Keep the C++ session, tensor
// and allocator handles in one runtime. Only NumPy buffers cross the boundary.
#include <onnxruntime_cxx_api.h>
#include <pybind11/pybind11.h>
#include <pybind11/numpy.h>
#include <array>
#include <memory>
#include <vector>
#include <string>

namespace py = pybind11;

struct Graph {
    Ort::Session session{nullptr};
    std::vector<std::string> inputs, outputs;
    std::vector<const char*> in, out;

    void load(Ort::Env& env, const std::string& path, Ort::SessionOptions& options,
              Ort::PrepackedWeightsContainer& cache) {
        session = Ort::Session(env, path.c_str(), options, cache);
        inputs = session.GetInputNames();
        outputs = session.GetOutputNames();
        for (auto& s : inputs) in.push_back(s.c_str());
        for (auto& s : outputs) out.push_back(s.c_str());
    }
};

struct Pair : std::enable_shared_from_this<Pair> {
    // Destruction is in reverse declaration order. Sessions must go first.
    Ort::Env env;
    Ort::MemoryInfo cpu = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    py::array mapping;
    std::vector<Ort::Value> tensors;
    Ort::PrepackedWeightsContainer cache;
    Graph graphs[2];

    Pair(const std::string& root, py::array weights, py::list records, int threads, bool verbose)
        : env(verbose ? ORT_LOGGING_LEVEL_INFO : ORT_LOGGING_LEVEL_WARNING, "vieneu"),
          mapping(std::move(weights)) {
        if (mapping.ndim()!=1 || !mapping.dtype().is(py::dtype::of<float>()) ||
            mapping.strides(0)!=4 || records.size()!=84 || threads<1)
            throw std::invalid_argument("Invalid backbone layout");
        Ort::SessionOptions options[2];
        for (auto& opt : options) {
            opt.SetGraphOptimizationLevel(ORT_ENABLE_ALL);
            opt.SetIntraOpNumThreads(threads);
            opt.SetInterOpNumThreads(1);
            opt.AddConfigEntry("session.intra_op.allow_spinning", "0");
        }
        tensors.reserve(records.size());
        for (auto item : records) {
            auto row = py::cast<py::list>(item);
            size_t offset = row[2].cast<size_t>();
            int64_t shape[]{row[3].cast<int64_t>(), row[4].cast<int64_t>()};
            for (auto d : shape)
                if (d<=0 || d>3072) throw std::invalid_argument("Invalid matrix dimensions");
            size_t count = shape[0]*shape[1];
            if (offset%4 || offset/4+count>static_cast<size_t>(mapping.size()))
                throw std::invalid_argument("Invalid weight offset");
            auto data = static_cast<float*>(mapping.mutable_data()) + offset/4;
            tensors.emplace_back(Ort::Value::CreateTensor<float>(cpu, data, count, shape, 2));
            for (int i=0; i<2; ++i)
                options[i].AddInitializer(row[i].cast<std::string>().c_str(), tensors.back());
        }
        py::gil_scoped_release release;
        graphs[0].load(env, root+"/vieneu_prefill.onnx", options[0], cache);
        graphs[1].load(env, root+"/vieneu_decode_step.onnx", options[1], cache);
    }

    struct Result {
        std::shared_ptr<Pair> owner;
        std::vector<Ort::Value> values;
    };

    py::list run(unsigned index, py::dict feed) {
        if (index>1) throw std::invalid_argument("Unknown graph");
        auto& g = graphs[index];
        if (feed.size()!=g.inputs.size()) throw std::invalid_argument("Unexpected inputs");
        std::vector<Ort::Value> args;
        std::vector<py::array> arrays;
        args.reserve(feed.size());
        arrays.reserve(feed.size());
        for (auto& name : g.inputs) {
            auto a = py::array::ensure(feed[py::str(name)], py::array::c_style);
            if (!a) throw std::invalid_argument("Invalid tensor");
            auto type = name=="position_ids" ? ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64
                                             : ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT;
            auto expected = type==ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64 ?
                py::dtype::of<int64_t>() : py::dtype::of<float>();
            if (!a.dtype().is(expected)) throw std::invalid_argument("Incorrect dtype: "+name);
            std::vector<int64_t> shape(a.shape(),a.shape()+a.ndim());
            args.emplace_back(Ort::Value::CreateTensor(cpu, const_cast<void*>(a.data()),
                              a.nbytes(), shape.data(), shape.size(), type));
            arrays.emplace_back(std::move(a));
        }
        auto result = std::make_unique<Result>();
        result->owner = shared_from_this();
        {
            py::gil_scoped_release release;
            result->values = g.session.Run(Ort::RunOptions{nullptr}, g.in.data(), args.data(),
                                          args.size(), g.out.data(), g.out.size());
        }
        auto* values = result.get();
        py::capsule lifetime(values, [](void* p){ delete static_cast<Result*>(p); });
        result.release();
        py::list outputs;
        for (auto& v : values->values) {
            auto info = v.GetTensorTypeAndShapeInfo();
            if (info.GetElementType()!=ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT)
                throw std::runtime_error("Unexpected output type");
            outputs.append(py::array_t<float>(info.GetShape(),v.GetTensorMutableData<float>(),lifetime));
        }
        return outputs;
    }
};

PYBIND11_MODULE(_vieneu_shared, m) {
    py::class_<Pair,std::shared_ptr<Pair>>(m, "Pair")
        .def(py::init<const std::string&, py::array, py::list, int, bool>())
        .def("run", &Pair::run);
}
