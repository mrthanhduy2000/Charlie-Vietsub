const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('../vi-quality');
test('legacy repair distinguishes truncated lead-ins from naturally concise answers and ASR fragments', () => {
    const src = 'When you first open the application, you should sign in and check the list of courses.';
    assert.equal(Q.legacyConflict(src, 'Trước khi bạn mở ứng dụng'), true);
    assert.equal(Q.legacyConflict(src, 'Mở ứng dụng, đăng nhập và xem khóa học.'), false);
    assert.equal(Q.legacyConflict(src, 'Mở ứng dụng, đăng nhập và xem khóa học'), false);
    assert.equal(Q.legacyConflict(src.slice(0, -1), 'Trước khi bạn mở ứng dụng'), false);
    assert.equal(Q.legacyConflict('[Music] ' + src, 'Trước khi bạn mở ứng dụng'), false);
    assert.equal(Q.legacyConflict('The speaker looked at the audience and asked, "What do you want to learn?"', 'Diễn giả hỏi'), true);
    assert.equal(Q.legacyConflict('Thank you very much, from the very bottom of my heart, for all the encouragement.', 'Cảm ơn bạn rất nhiều'), false);
});
test('multipliers and comparison direction survive normalization', () => {
    for (const n of [2, 10, 100]) for (const [i, unit] of ['thousand', 'million', 'billion'].entries()) {
        for (const [j, vi] of ['nghìn', 'triệu', 'tỷ'].entries()) {
            const result = Q.assessPreservation(n + ' ' + unit + ' USD', n + ' ' + vi + ' USD');
            assert.equal(result.issues.some(x => x.type === 'fact-value'), i !== j);
        }
    }
    for (const [source, bad, good] of [['no more than 5', 'ít nhất 5', 'tối đa 5'], ['no fewer than 5', 'tối đa 5', 'ít nhất 5']]) {
        assert.ok(Q.assessPreservation(source, bad).issues.some(x => x.type === 'meaning-comparison'));
        assert.equal(Q.assessPreservation(source, good).issues.length, 0);
    }
    assert.equal(Q.assessPreservation('2 billion USD', '2 tỉ USD').issues.length, 0);
    assert.ok(Q.assessPreservation('10 kg', 'âm 10 kg').issues.some(x => x.critical));
});
const corpus = require('./preservation-corpus');
test('legacy conflict checks preserve actual ASR notes and signed values while rejecting shifted dialogue', () => {
    assert.equal(Q.legacyConflict('Please pay attention.', '[Âm nhạc]'), true);
    assert.equal(Q.legacyConflict('S [Musik]', '[Âm nhạc]'), false);
    assert.equal(Q.legacyConflict('The return was negative 4%.', 'Lợi suất là âm 4%.'), false);
    assert.equal(Q.legacyConflict('The return was minus 4%.', 'Lợi suất là 4%.'), true);
    assert.equal(Q.legacyConflict('Take that minus 10%.', 'Lấy số đó trừ đi 10%.'), false);
    assert.equal(Q.legacyConflict('100 ล้าน', '100 triệu'), false);
    assert.equal(Q.legacyConflict('2 พันล้าน', '2 triệu'), true);
    assert.equal(Q.legacyConflict('3 juta', '3 triệu'), false);
    assert.equal(Q.legacyConflict('3 miliar', '3 triệu'), true);
    assert.equal(Q.legacyConflict('Price: 25 USD.', 'Giá 35 USD.'), true);
});
for (const c of corpus) test(`preservation: ${c.kind} detects corruption and accepts an equivalent rendering`, () => {
    assert.equal(Q.assessPreservation(c.src, c.good).issues.length, 0, c.good);
    assert.ok(Q.assessPreservation(c.src, c.bad).issues.some(i => i.critical), c.bad);
});
const equivalent = [
    ['A drink costs $3 to $5.', 'Một đồ uống có giá từ 3 đến 5 đô la.'],
    ['A week costs $3 to $5,000.', 'Một tuần tốn từ 3.000 đến 5.000 đô la.'],
    ['The percentage is 5%.', 'Tỷ lệ là năm phần trăm.'],
    ['We use 100% of it.', 'Chúng tôi dùng toàn bộ.'],
    ['It is a two and 1/2 hour task and a 45-minute workout.', 'Đó là công việc hai tiếng rưỡi và buổi tập 45 phút.'],
    ['It takes .1 seconds.', 'Việc đó mất 0,1 giây.'],
    ['The bath lasts 20 seconds.', 'Hãy ngâm 20 giây.'],
    ['It costs $1,000.', 'Nó có giá $1,000.'],
    ['A trip is 2 km long.', 'Chuyến đi dài 2000 m.'],
    ['Call 46219 7839.', 'Gọi số 462-197-839.'],
    ['The water is 60 degrees.', 'Nước ở nhiệt độ 15 độ C.'],
    ['It is not more than 5.', 'Nó không vượt quá 5.'],
    ['It is higher than 5.', 'Nó không thấp hơn 5.'],
    ['Do not forget the password.', 'Hãy nhớ mật khẩu.'],
    ['It does not increase the load.', 'Nó giữ nguyên tải trọng.'],
    ['The United Nations issued a statement.', 'Liên Hợp Quốc đưa ra một tuyên bố.']
];
for (const [src, vi] of equivalent) test(`preservation abstains from unsupported inference: ${src}`, () => {
    assert.equal(Q.assessPreservation(src, vi).issues.length, 0);
});
test('refinement cannot trade a new factual error for fewer fluency warnings', () => {
    const src = 'The ticket costs $25.';
    const first = ['Vé có giá 25 đô la.'], again = ['Vé có giá 35 đô la.'];
    const q1 = [Q.assess(src, first[0])], q2 = [Q.assess(src, again[0])];
    q1[0].score = 20;
    assert.deepEqual(Q.pickRefined(first, again, q1, q2), first);
});
test('refinement repairs facts even if a stylistic warning remains', () => {
    const src = 'The ticket costs $25.', first = ['Vé có giá 35 đô la.'], again = ['Vé có giá 25 đô la.'];
    const q1 = [Q.assess(src, first[0])], q2 = [Q.assess(src, again[0])]; q2[0].score = 5;
    assert.deepEqual(Q.pickRefined(first, again, q1, q2), again);
});
test('an unparseable replacement cannot silently erase evidence of a factual mismatch', () => {
    const src = 'It weighs 5kg.', first = ['Nó nặng 6kg.'], again = ['Nó nặng vài cân.'];
    assert.deepEqual(Q.pickRefined(first, again, [Q.assess(src, first[0])], [Q.assess(src, again[0])]), first);
});
test('refinement selection rejects changed cardinality and newly shifted windows', () => {
    const sources = ['The batch weighs 5kg.', 'The batch weighs 9kg.'];
    const first = ['Lô hàng nặng 5kg.', 'Lô hàng nặng 9kg.'];
    const swapped = [first[1], first[0]];
    const a = Q.assessWindow(sources, first), b = Q.assessWindow(sources, swapped);
    assert.ok(b.every(q => q.issues.some(i => i.type === 'misaligned')));
    assert.deepEqual(Q.pickRefined(first, swapped, a, b), first);
    assert.deepEqual(Q.pickRefined(first, [first[0]], a, [a[0]]), first);
});
test('aligned refinements are accepted atomically without mixing boundaries', () => {
    const sources = ['The batch weighs 5kg.', 'The batch weighs 9kg.'];
    const corrected = ['Lô hàng nặng 5kg.', 'Lô hàng nặng 9kg.'], first = [corrected[1], corrected[0]];
    assert.deepEqual(Q.pickRefined(first, corrected, Q.assessWindow(sources, first), Q.assessWindow(sources, corrected)), corrected);
});
test('semantic uncertainty is explicit and review requirements do not alone spend budget', () => {
    const src = 'If the pressure rises, stop because the valve may fail.';
    const q = Q.assess(src, 'Nếu áp suất tăng, hãy dừng vì van có thể hỏng.');
    assert.equal(q.preservation.semanticVerified, false);
    assert.ok(q.preservation.review.includes('conditional-relation'));
    assert.ok(q.preservation.review.includes('causal-relation'));
    assert.equal(q.needsRefine, false);
    assert.equal(q.dimensions.relations.status, 'unchecked');
});
test('an unrelated negative sentence cannot hide a later lost negation', () => {
    const r = Q.assessPreservation('We do not change the price. This does not increase pressure.', 'Chúng tôi không đổi giá. Điều này làm tăng áp suất.');
    assert.ok(r.issues.some(i => i.type === 'meaning-negation'));
});
test('unrelated comparison words do not invert the numerical clause', () => {
    assert.equal(Q.assessPreservation('The load is less than 5kg.', 'Cao hơn bạn nghĩ. Tải trọng nhỏ hơn 5kg.').issues.length, 0);
});
test('multiple occurrences of a predicate remain uncertain rather than asserting a negation error', () => {
    assert.equal(Q.assessPreservation('This increases demand but does not increase pressure.', 'Điều này tăng nhu cầu nhưng không làm tăng áp suất.').issues.length, 0);
});
test('the real refinement prompt asks for a conservation check without an additional model action', () => {
    const B = require('./bg-env').bgEnv(async () => { throw new Error('No network expected'); });
    const base = { sentences: ['The batch weighs 5kg.'], context: {} };
    assert.doesNotMatch(B.sandbox.buildUnitPrompt(base).user, /KIỂM TRA BẢO TOÀN/);
    const prompt = B.sandbox.buildUnitPrompt({ ...base, refine: { draft: ['Lô hàng nặng 6kg.'], issues: ['Sai dữ kiện'] } }).user;
    assert.match(prompt, /KIỂM TRA BẢO TOÀN/);
    assert.match(prompt, /phủ định, so sánh, điều kiện và nguyên nhân/);
    assert.match(prompt, /không tự đoán dữ kiện/);
});
test('mixed digit and word quantities cannot be paired by dimension count alone', () => {
    const src = 'At 2 minutes I still feel good, but at minute 3 it becomes hard.';
    const vi = 'Ở phút thứ hai tôi vẫn thấy ổn, nhưng đến 3 phút thì bắt đầu khó khăn.';
    assert.equal(Q.assessPreservation(src, vi).issues.length, 0);
});
test('new addition or repetition evidence cannot be traded for a lower fluency score', () => {
    const src = 'Please pay $25 for the ticket.', first = ['Trả 25 đô la cho vé.'];
    const again = ['Trả 25 đô la cho vé. Đây là phần giải thích bổ sung rất dài với những thông tin chưa được nhắc tới trong câu gốc và nhiều lời bình luận khác.'];
    const a = [Q.assess(src, first[0])], b = [Q.assess(src, again[0])]; a[0].score = 100;
    assert.ok(b[0].issues.some(i => i.type === 'addition'));
    assert.deepEqual(Q.pickRefined(first, again, a, b), first);
});
