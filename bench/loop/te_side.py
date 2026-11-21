"""TokenEconomizer's own detector (SpiralState + is_stuck, default thresholds, no paid judge) on the shared traces."""
import json, sys
sys.path.insert(0, sys.argv[1])
from tokeneconomizer.loopguard.state import SpiralState
from tokeneconomizer.loopguard.rules import is_stuck, DEFAULT_THRESHOLDS
out = {}
for t in json.load(open(sys.argv[2])):
    st, first, hits = SpiralState(), None, 0
    for i, c in enumerate(t["calls"], 1):
        st.update(c["tool"], c["args"], c["result"], failed=c["failed"])
        if is_stuck(st, DEFAULT_THRESHOLDS):
            hits += 1
            first = first or i
    out[t["name"]] = {"first": first, "hits": hits}
print(json.dumps(out))
