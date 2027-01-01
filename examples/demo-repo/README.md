# Runnable examples

Run:

```bash
npm run demo:repo
```

Try the decorator examples:

```bash
npm run demo:decorators
```

The movie and airport demo prints each result and checks it with Node’s strict assertions.
An incorrect result exits with a nonzero status so CI catches regressions.

The demo checks:

- structured search with combined field filters
- result limits, typed projections and legacy string projections
- null handling, date and time ranges, and rejected searches on unindexed fields
- keyword best-match with typo correction (on a `oneEditAway` title field) and
  stemming-aware fields
- autocomplete suggestions using breadth-first prefix prediction and one-edit
  fallback

The decorator examples demonstrate:

- `@Entity` + field decorators producing compiled schemas
- decorator metadata initialization requirement
- collections, ranges, and alternative decorator names
