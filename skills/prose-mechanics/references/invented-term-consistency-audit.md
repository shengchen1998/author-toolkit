# Invented-Term Consistency Audit Reference

Reads canonical invented terms from `invented-terms.txt` (one per line,
exact casing/hyphenation as it should appear — e.g. `the Ledger`) and
flags every occurrence whose casing doesn't match exactly.

## What This Catches
Capitalization drift only. If the canonical form is "the Ledger", this
audit flags "the ledger" and "The ledger" (case mismatches on an exact
word match). **Note:** Spelling variants (e.g. "Ledgar" vs "Ledger") and
hyphenation differences (e.g. "well-lit" vs "well lit") are NOT detected
— only exact-text case mismatches on literal term matches.

## What This Does NOT Catch
Terms outside the reference list. Record the source and limits of the list used.

## Engine Hook
If `command -v scriptorium` succeeds, run
`scriptorium prose audit invented-term-consistency <chapter>`. Without the
engine, scan the configured list manually. If the file is missing, use
supplied terms or approved Story Bible forms for a manual scan. Report
observed variants separately when canon is unknown. Ask which form is
canonical only if a required choice depends on it.
