// Kept as a stable import path for early callers. The compatibility runtime owns
// the transactional implementation so Storage semantics cannot drift.
export { AppManager, MemoryStorage } from "../compat/runtime.js";
