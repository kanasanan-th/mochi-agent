# Reading strategy (saves tokens, avoids errors)

## Triage by size
- Under ~2,000 tokens: read it whole.
- 2,000-20,000: outline, then the sections that matter.
- Over 20,000: outline, `--find` for the specific terms, then those sections only. Summarise in passes (section by section) and merge.

## Question-driven reading
1. Write the question in one sentence ("What are the rate limits for the upload API?").
2. List 3-5 search terms and synonyms (including Thai/English variants, abbreviations).
3. `--find` each term; collect the section numbers that appear more than once.
4. Read those sections; stop when the question is answered.

## Summarising
- Structure: purpose (1-2 sentences), key points (5-8 bullets), decisions and numbers, open issues, where to read more (section numbers).
- Keep numbers, names, dates and conditions exactly as written; do not round or paraphrase them.
- Separate **what the document says** from **your interpretation** (label the second).
- If two sections disagree, report both with their locations.

## Long documents across turns
Keep a running note: sections read, facts found (with section numbers), sections still unread. Continue from the note instead of re-reading.

## Formats
| Format | Notes |
| --- | --- |
| `.md`, `.txt`, `.rst` | Headings come from `#` lines; plain text uses numbered or ALL-CAPS lines |
| `.html` | Scripts and styles are dropped; headings from `<h1>`-`<h6>` |
| `.docx` | Headings come from Word heading styles; tracked changes and comments are not read |
| `.csv`, `.tsv` | Outline is header and row count; compute on the file with a script |
| `.json` | Outline is the top-level keys |
| `.pdf` | Needs `pdftotext`; scanned PDFs have no text layer (needs OCR first); outline is per page |
Files over 100 MB are refused. Unreadable or encrypted files give a clear error: ask for another copy.
