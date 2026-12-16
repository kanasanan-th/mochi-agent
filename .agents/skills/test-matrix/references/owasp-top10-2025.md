# OWASP Top 10:2025 - what to test

Source: https://owasp.org/Top10/2025/ . Use only against your own code in a local or test environment. Tag tests `[sec:Axx]`.

## A01 Broken Access Control (includes SSRF, path traversal, CSRF)
- User B cannot read, change or delete user A's resource by changing an id (IDOR). Missing or wrong role is refused.
- Path inputs with `../`, absolute paths, symlinks, encoded separators and null bytes stay inside the allowed folder.
- Server-side fetch of a user-supplied URL refuses `localhost`, private ranges, link-local/cloud metadata addresses, other schemes (`file:`), and redirects to them.
- State-changing requests need a CSRF defence where cookies are used.
- Deny by default: a new route without a rule is not open.

## A02 Security Misconfiguration
- Production defaults are safe: debug off, no default credentials, no directory listing, no stack traces to users.
- Security headers and CORS are restrictive; unused features/ports are off; error pages leak nothing.
- Desktop/Electron: context isolation on, node integration off in renderers, navigation and new windows restricted.

## A03 Software Supply Chain Failures
- A lockfile exists and installs use it (`npm ci`); dependency audit shows no unaddressed high/critical issues.
- No unpinned remote code at build or run time (`curl | sh`, floating tags); install scripts reviewed.
- CI uses least-privilege tokens; build output is reproducible or at least checksummed.
Tools: `npm audit`, `pip-audit`, `osv-scanner`, `gitleaks` (secrets in history).

## A04 Cryptographic Failures
- Tokens, ids and salts come from a CSPRNG (not `Math.random`). Passwords use a slow salted hash (argon2/bcrypt/scrypt).
- No MD5/SHA-1 for security; TLS verification is not disabled; keys are not in code or logs.
- Sensitive data is encrypted at rest and in transit where required; comparison of secrets is constant-time.

## A05 Injection
- Shell: `; | & $() \`` and newlines in input are never executed; arguments are passed as arrays, not concatenated strings.
- SQL/NoSQL: quotes, `' OR 1=1`, operators in JSON are treated as data (parameterised queries).
- HTML/JS: `<script>`, event attributes, `javascript:` URLs are escaped or sanitised on output.
- Also: template, LDAP, header/CRLF, log and path injection.

## A06 Insecure Design
- Abuse cases from the design: replay, parallel requests, skipping steps, negative amounts, huge quantities.
- Rate limits, quotas and size/type limits hold; limits are enforced server-side.
- Business rules still hold when called in an unexpected order.

## A07 Authentication Failures
- Wrong, expired, missing and malformed credentials are refused with one generic message; no user enumeration by timing or text.
- Session and token are invalidated on logout, password change and expiry; tokens are bound to their audience.
- Brute force is slowed or locked; weak passwords refused where policy says so; MFA flow cannot be skipped.

## A08 Software or Data Integrity Failures
- Untrusted serialized data (JSON, YAML, pickle, XML) is size-limited, schema-validated and never deserialised into executable objects.
- Updates, plugins and downloaded files are verified (hash/signature) before use.
- Mass assignment: extra fields in input cannot set protected properties.

## A09 Security Logging and Alerting Failures
- Login failures, access denials and input-validation failures are logged with enough context.
- Logs contain no secrets, tokens, full card numbers or personal data; newlines in input cannot forge log lines.
- Errors in logging do not stop the request or hide the original error.

## A10 Mishandling of Exceptional Conditions
- On any failure the system fails closed (deny/stop), never open.
- No half-written state after an exception; resources (files, handles, locks) are released; retries are bounded and idempotent.
- Unexpected input types, null/undefined, huge values and timeouts give a controlled error without internals.
- Unhandled promise rejections and uncaught exceptions are handled at the process boundary.
