# Struktur Test Himtara

Struktur folder `tests/` mengikuti `src/` (satu file test per modul).

```
tests/
├── actions/    auth, gems.{list,search,write,reviews,admin}, users, contact
├── api/        auth-refresh, upload, contact
├── lib/        utils, geo, cache, google-maps
│   ├── auth/       jwt, validate
│   └── firebase/   admin, client
├── schemas/    schemas
├── types/      firestore
├── middleware.test.ts
└── helpers/    fixtures.ts (data bantu gems, bukan file test)
```

## Perintah
- Semua test + coverage : `npx vitest run --coverage`
- Satu folder           : `npx vitest run tests/actions`
- Satu file             : `npx vitest run tests/lib/geo.test.ts`
- Mode watch            : `npx vitest`
