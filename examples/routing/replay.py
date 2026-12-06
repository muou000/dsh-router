"""Offline #13 research fixture. Run with Python 3; uses only the standard library."""
import json
from pathlib import Path


def exclusion(facts, request):
    if request.get("tools") and facts["tools"] is not True:
        return "tools_unknown" if facts["tools"] is None else "tools_unsupported"
    demand = request.get("total_tokens")
    if demand is not None:
        if facts["context"] is None:
            return "context_unknown"
        if demand > facts["context"]:
            return "context_exceeded"
    ceiling = request.get("paid_ceiling")
    if ceiling is not None and facts["source"] == "paid":
        if facts["quote"] is None:
            return "paid_quote_unknown"
        if facts["quote"] > ceiling:
            return "paid_quote_over_ceiling"
    return None


def freeze(snapshot, path, facts, request):
    ordered, rejected = [], {}
    for name in snapshot["paths"][path]:
        group = snapshot["groups"][name]
        if group["order"] not in ("manual", "quality_first"):
            raise ValueError(f"unsupported fixture ordering: {group['order']}")
        ranked = []
        for position, candidate in enumerate(group["ids"]):
            info = facts[candidate]
            reason = "duplicate" if candidate in ordered else exclusion(info, request)
            if group["order"] == "quality_first" and info["rating"] is None:
                reason = reason or "rating_unknown"
            if reason:
                rejected[f"{name}/{candidate}"] = reason
                continue
            key = (position,)
            if group["order"] == "quality_first":
                cost = info["cost"]
                # All fixture candidates have equal affinity and compute-scope order.
                source_order = ("free", "subscription", "paid", "unknown").index(info["source"])
                key = (-info["rating"], cost is None, cost or 0, source_order, position, info["binding"])
            ranked.append((key, candidate))
        ordered.extend(candidate for _, candidate in sorted(ranked))
    return tuple(ordered), rejected


def execute(ledger, facts, events):
    attempts = []
    if not ledger:
        return attempts, "no_eligible_candidates"
    for candidate in ledger:
        for credential in facts[candidate]["credentials"]:
            event = events[len(attempts)]
            attempts.append(f"{candidate}/{credential}")
            if event == "ok":
                return attempts, "success"
            if event == "chunk_then_error":
                return attempts, "interrupted_after_output"
            if event == "invalid_request":
                return attempts, "terminal_failure"
            if event == "retryable_transport":
                break
            if event != "retryable_quota":
                raise ValueError(f"unrecognized fixture event: {event}")
    return attempts, "exhausted"


def replay(snapshot, case):
    overrides = case.get("facts", {})
    facts = {key: {**entry, **overrides.get(key, {})} for key, entry in snapshot["candidates"].items()}
    ledger, excluded = freeze(snapshot, case["path"], facts, case.get("request", {}))
    attempts, status = execute(ledger, facts, case["events"])
    if len(attempts) != len(case["events"]):
        raise ValueError(f"{case['id']}: unused simulated events")
    return {"ledger": list(ledger), "excluded": excluded, "attempts": attempts, "status": status}


if __name__ == "__main__":
    data = json.loads(Path(__file__).with_name("candidates.json").read_text(encoding="utf-8"))
    for case in data["cases"]:
        result = replay(data, case)
        if result != case["expected"]:
            raise SystemExit(f"FAIL {case['id']}: expected {case['expected']}, got {result}")
        print(f"PASS {case['id']}: {json.dumps(result, separators=(',', ':'))}")
    print(f"{len(data['cases'])}/{len(data['cases'])} passed")
