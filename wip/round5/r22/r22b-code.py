# IVA round 22, part 2 (check B of round 21). python3 r22b-code.py <tree>, after r22-code.py
import sys
root = sys.argv[1]
p = root + '/site/assistant-core.js'; s = open(p).read()
assert 'round 22' in s and 'first_said' not in s
def rep(old, new, n=1):
    global s
    k = s.count(old); assert k == n, (k, old[:90]); s = s.replace(old, new)
# 1. the rate he taps on "Which IVA rate?" is the rate written: his base and IVA held carry it
rep("    const hp = c.rate ? Object.assign({}, c.mine, r === 'read' && rateFits(c.mine.net, c.mine.vat, c.shown.read.vat_pct) ? { vat_pct: c.shown.read.vat_pct } : {}) : pick;",
    """    // (round 22, check B of round 21) ...and with the rate tapped where they do not: the rate the button names is the rate
    // written ("21 % as on the invoice" tapped beside his 105 + 16: round 21 wrote the 10 he had taken back, the invoice's
    // base and IVA going with 21 kept it off his figures, rateKept)
    // His base and IVA that carry the other rate keep it while they are held: the rate tapped is his (rate_said), and
    // "Which base and IVA?" then asks between his figures and the invoice's, his carrying their own rate (round 11: 10,
    // never 21 beside 110 + 11)
    const tr = c.rate && r === 'read' && finite(c.shown.read.vat_pct) ? Number(c.shown.read.vat_pct) : null, own = c.rate && finite(c.mine.vat_pct) && rateFits(c.mine.net, c.mine.vat, c.mine.vat_pct) && !rateFits(c.mine.net, c.mine.vat, tr);
    const hp = c.rate ? Object.assign({}, c.mine, r === 'read' && !own ? { vat_pct: tr } : {}) : pick;""")
# 2. figures of his that carry both rates (0 + 0; a few cents) answer nothing: asked, as for neither
rep("      if (fo && !fm) { merged.vat_pct = po;", "      const amb = rateFits(read.held.net, read.held.vat, 4) && rateFits(read.held.net, read.held.vat, 21);   // (round 22) 0 + 0, a few cents: no rate told\n      if (fo && !fm && !amb) { merged.vat_pct = po;")
rep("      else if (!fm && !fo) figPick = Object.assign(", "      else if (fm === fo || amb) figPick = Object.assign(")
# 5. figures of his that carry the other rate and do not make the card's total ("none, or 10 %?" open at 125, then
# 110 + 11): the rate they carry is kept as his beside the base and IVA left empty (marked as tapped: never "as you
# said"); round 21 took it onto the card and lost it with the emptied base and IVA (none kept, no question)
rep("if (rateHis !== null) rateHis = po; }", "if (rateHis !== null) rateHis = po; else if (finite(merged.amount) && !figuresFit(merged.amount, read.held.net, read.held.vat)) { rateHis = po; figTap = po; } }")
rep("  let figPick = null;\n", "  let figPick = null, figTap = null;   // (round 22) figTap: the rate his base and IVA carry, kept as his (not said)\n")
rep("state.rate_tap === rateHis) nextState.rate_tap = rateHis;\n", "state.rate_tap === rateHis) nextState.rate_tap = rateHis;\n  if (kind === 'create_expense' && figTap !== null && rateHis === figTap) nextState.rate_tap = figTap;   // (round 22) carried by his figures, not said\n")
# 4. a rate question that waited for "Is the total X?" is asked after it also where the total he gave emptied the card's
# rate with its base and IVA (4/24: "no, 10", 110 + 16, then 121 tapped: round 21 left the rate empty with no question)
rep("(!owed.rate || (finite(v.fields.vat_pct) ? Number(v.fields.vat_pct) : null) === (finite(owed.shown.mine.vat_pct) ? owed.shown.mine.vat_pct : null))) {",
    "(!owed.rate || (finite(v.fields.vat_pct) ? Number(v.fields.vat_pct) : null) === (finite(owed.shown.mine.vat_pct) ? owed.shown.mine.vat_pct : null) || (owed.total && !finite(v.fields.vat_pct)))) {")
# 3. "as in your first message" only on a rate his first message's words hold (first_said)
rep("  const doc = !!(opts.document || state.doc); if (doc) nextState.doc = true;\n",
    """  const doc = !!(opts.document || state.doc); if (doc) nextState.doc = true;
  // (round 22, check B of round 21) what the words of his first message about a typed expense hold (first_said): the rate
  // he states in them (pct), and whether they carry its base and IVA (figs); "as in your first message" is said only of a
  // rate they hold, never of one the model filled in ("Plumber 121", the model giving 21: "21 % as in your first message")
  if (kind === 'create_expense' && !doc) {
    const said0 = handTurn ? firstSaidOf(state) : (() => { const a = amountsIn(saidNow), c = k => finite(read[k]) && a.has(parseCents(read[k])); return { pct: rateNow, figs: c('net') && c('vat') }; })();
    if (said0 && (said0.pct !== null || said0.figs)) nextState.first_said = { pct: said0.pct, figs: !!said0.figs };
  }
""")
rep("    if (po !== null && !(has(read.vat_pct) ? Number(read.vat_pct) === po : rateFits(read.net, read.vat, po))) figPick.not_doc = true;\n",
    """    if (po !== null && !(has(read.vat_pct) ? Number(read.vat_pct) === po : rateFits(read.net, read.vat, po))) figPick.not_doc = true;
    const f0 = firstSaidOf(nextState);
    if (po !== null && !doc && !(f0 && (f0.pct === po || (f0.figs && rateFits(read.net, read.vat, po))))) figPick.not_doc = true;   // (round 22)
""")
rep("function figOwedOf(st) {",
    """// (round 22) what his first message's words hold (state.first_said: { pct, figs }), or null
function firstSaidOf(st) {
  const f = st && st.first_said && typeof st.first_said === 'object' && !Array.isArray(st.first_said) ? st.first_said : null;
  return f ? { pct: finite(f.pct) && f.pct >= 0 && f.pct <= 100 ? Number(f.pct) : null, figs: f.figs === true } : null;
}
function figOwedOf(st) {""")
rep("  if (rateOf(state) !== null && state.rate_tap === rateOf(state)) s.rate_tap = state.rate_tap;   // (round 21) ...or tapped\n",
    "  if (rateOf(state) !== null && state.rate_tap === rateOf(state)) s.rate_tap = state.rate_tap;   // (round 21) ...or tapped\n  if (state.kind === 'create_expense' && firstSaidOf(state)) s.first_said = firstSaidOf(state);   // (round 22) ...what his first message held\n")
# 6. his base and IVA stated again in his words, the same as held ("la base era 110 y el IVA 11" after a total of his
# emptied the card's): given in this message, as when they change (round 21 dropped the open rate question beside them)
rep("    if (!figPick && !takeBack && pend && rateNow === null && finite(read.held.net) && finite(read.held.vat) && ['net', 'vat'].some(k => parseCents(read.held[k]) !== parseCents(h0[k]))) {\n",
    """    // (round 22) his base and IVA stated again in his words in this message, the same as held ("la base era 110 y el IVA
    // 11" after a total of his emptied the card's): given in this message, as when they change ("Is the total X?" from
    // them where they do not make it; round 21 dropped the rate question beside them, the rate left empty)
    const figsNew = ['net', 'vat'].some(k => parseCents(read.held[k]) !== parseCents(h0[k])), figsSaid = ['net', 'vat'].every(k => finite(read.held[k]) && said.has(parseCents(read.held[k])));
    if (!figPick && !takeBack && pend && rateNow === null && finite(read.held.net) && finite(read.held.vat) && (figsNew || figsSaid)) {
      if (!figsNew && !mine('amount')) newFigs = true;
""")
open(p, 'w').write(s)
w = root + '/worker/worker.js'; t = open(w).read()
assert 'first_said' not in t
old1 = "st.rate_tap != null ? { rate_tap: st.rate_tap } : {}) : {});"
old2 = "c.rate_tap != null ? { rate_tap: c.rate_tap } : {}) : {}"
assert t.count(old1) == 1 and t.count(old2) == 1
t = t.replace(old1, "st.rate_tap != null ? { rate_tap: st.rate_tap } : {}, st.first_said ? { first_said: st.first_said } : {}) : {});")
t = t.replace(old2, "c.rate_tap != null ? { rate_tap: c.rate_tap } : {}, c.first_said ? { first_said: c.first_said } : {}) : {}")
open(w, 'w').write(t)
print('r22b code applied')
