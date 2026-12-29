const test = require("node:test");
const assert = require("node:assert/strict");
const { legacyConflict } = require("../vi-quality");

test("a stale duplicate determiner is retried with a complete sentence", () => {
    assert.equal(legacyConflict("We spent another week studying.", "Chúng tôi học thêm một một tuần."), true);
    assert.equal(legacyConflict("I found a book.", "Tôi tìm thấy một một cuốn sách."), true);
    assert.equal(legacyConflict("She gave an example.", "Cô ấy đưa ra một một cái ví dụ."), true);
    assert.equal(legacyConflict("We spent another week studying.", "Chúng tôi học thêm một tuần."), false);
});

test("legitimate repetitions, punctuation, dates and scores do not request a paid retry", () => {
    for (const [src,vi] of [
        ["It was a draw.", "Tỉ số một một lần đó."],
        ["An example, one by one.", "Từng người một một lần."],
        ["We take a test.", "Mỗi người một một lần."],
        ["I have a, a book.", "Tôi có một, một cuốn sách."],
        ["We had a meeting in January.", "Vào tháng một một ngày đẹp trời, chúng tôi gặp nhau."],
        ["A one on one conversation.", "Trò chuyện một một lần đầu."],
        ["Another look over there.", "Ở đó đó."],
        ["I bought a a book.", "Tôi mua một một cuốn sách."]
    ]) assert.equal(legacyConflict(src,vi), false, src);
});
