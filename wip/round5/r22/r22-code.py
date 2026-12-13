# IVA round 22 (check A of round 21): a rate question is never dropped by his own base and IVA. python3 r22-code.py <tree>
import sys
p = sys.argv[1] + '/site/assistant-core.js'; s = open(p).read()
assert 'round 22' not in s
def rep(old, new, n=1):
    global s
    k = s.count(old); assert k == n, (k, old[:80]); s = s.replace(old, new)
# figChoice carries "total": a rate question that waits for the total question
rep("f.not_doc === true ? { not_doc: true } : {}) : null;\n}",
    "f.not_doc === true ? { not_doc: true } : {}, f.total === true ? { total: true } : {}) : null;\n}")
# the round-21 block: the open question (was) or the one owed behind another question (state.fig_owed); figures of his
# that carry neither rate and do not make the total keep the rate question, after "Is the total X?"
old_head = "    if (!figPick && !takeBack && was && was.rate && rateNow === null && finite(read.held.net) && finite(read.held.vat) && ['net', 'vat'].some(k => parseCents(read.held[k]) !== parseCents(h0[k]))) {\n      const rOf = x => x && finite(x.vat_pct) ? Number(x.vat_pct) : null, pm = rOf(was.shown.mine), po = rOf(was.shown.read);"
new_head = """    // (round 22, check A of round 21) the same for the rate question owed behind another question (state.fig_owed: "no,
    // 10, and it was for Can Nova", then "Can Blau, and the base was 110 and the IVA 11": round 21 wrote 110 + 11 at 21
    // with no question; live wrote 10); and figures of his that carry neither rate and do not make the total keep the rate
    // question, asked after "Is the total X?" (owed, figPick.later) or at once when that is not asked ("the base was 200
    // and the IVA 8", then 208 tapped: round 21 wrote the rate he had turned down with no question)
    const owedNow = !figPick && !(was && was.rate) ? figOwedOf(state) : null, pend = was && was.rate ? was : owedNow && owedNow.rate ? owedNow : null;
    if (!figPick && !takeBack && pend && rateNow === null && finite(read.held.net) && finite(read.held.vat) && ['net', 'vat'].some(k => parseCents(read.held[k]) !== parseCents(h0[k]))) {
      const rOf = x => x && finite(x.vat_pct) ? Number(x.vat_pct) : null, pm = rOf(pend.shown.mine), po = rOf(pend.shown.read);"""
rep(old_head, new_head)
rep("      else if (!fm && !fo && figuresFit(merged.amount, read.held.net, read.held.vat)) figPick = { mine: Object.assign({}, read.held, { vat_pct: pm }), read: Object.assign({}, read.held, { vat_pct: po }), shown: { mine: { vat_pct: pm }, read: { vat_pct: po } }, back: !!was.back, rate: true };",
    "      else if (!fm && !fo) figPick = Object.assign({ mine: Object.assign({}, read.held, { vat_pct: pm }), read: Object.assign({}, read.held, { vat_pct: po }), shown: { mine: { vat_pct: pm }, read: { vat_pct: po } }, back: !!pend.back, rate: true }, figuresFit(merged.amount, read.held.net, read.held.vat) ? {} : { later: true });")
# the owed block: a rate question that waited for the total question is asked as it was once that one is answered
rep("    if (parseCents(v.fields.amount) === parseCents(owed.at)) { figPick = owed; delete figPick.at; }",
    "    if (owed.total || parseCents(v.fields.amount) === parseCents(owed.at)) { figPick = owed; delete figPick.at; }")
# the question: "Is the total X?" before a rate question that waits for it (figPick.later)
o1 = "villaAsk || figQ || ivaAsk(kind, v.fields, nextState, ctx, { held: newFigs }) || longStayAsk(kind, v.fields, nextState, ctx, doc) || null;"
assert s.count(o1) == 1
i = s.index(o1); j = s.rindex("\n  let question = ", 0, i) + 1
s = s[:j] + "  const ivaQ = () => ivaAsk(kind, v.fields, nextState, ctx, { held: newFigs });\n" + s[j:]
rep(o1, "villaAsk || (figPick && figPick.later ? ivaQ() || figQ : figQ || ivaQ()) || longStayAsk(kind, v.fields, nextState, ctx, doc) || null;")
rep("figPick.not_doc ? { not_doc: true } : {});\n    if (question && question === figQ) nextState.figures = fq;",
    "figPick.not_doc ? { not_doc: true } : {}, figPick.later || figPick.total ? { total: true } : {});\n    if (question && question === figQ) nextState.figures = fq;")
open(p, 'w').write(s)
print('r22 code applied')
