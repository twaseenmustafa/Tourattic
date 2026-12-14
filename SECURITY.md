# Security

Please do not open a public issue for a security problem.

Use **[Report a vulnerability](https://github.com/twaseenmustafa/Tourattic/security/advisories/new)** instead. Only the maintainer sees it. Write what you did, what happened, and what you expected.

## What the app promises

- A guest never receives a Google token. Guests get one upload address per photo, and nothing else.
- The trip maker's refresh token is stored encrypted (AES-256-GCM), on the server only.
- Google access is limited to `drive.file`: the app only sees files it created itself.
- Photos are private. Friends see them through the server, never through an open Drive link, unless someone presses "Public link" on one photo.
- Secret codes are hashed with scrypt and have a limit on tries.
- Every database table has row level security on and no public policies.

If you find a way around one of these, that is exactly the report we want.
