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
    const hp = c.rate ? Object.assign({}, c.mine, r === 'read' ? { vat_pct: finite(c.shown.read.vat_pct) ? Number(c.shown.read.vat_pct) : null } : {}) : pick;""")
# 2. figures of his that carry both rates (0 + 0; a few cents) answer nothing: asked, as for neither
rep("      if (fo && !fm) { merged.vat_pct = po;", "      const amb = rateFits(read.held.net, read.held.vat, 4) && rateFits(read.held.net, read.held.vat, 21);   // (round 22) 0 + 0, a few cents: no rate told\n      if (fo && !fm && !amb) { merged.vat_pct = po;")
rep("      else if (!fm && !fo) figPick = Object.assign(", "      else if (fm === fo || amb) figPick = Object.assign(")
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
