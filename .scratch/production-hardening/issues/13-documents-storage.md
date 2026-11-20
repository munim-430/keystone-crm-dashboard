# 13: Documents with per-tenant storage

**What to build:** A member can upload a document to a candidate file or centre,
see it in the files and media pages, download it, and delete it. Tenant B cannot
read or download tenant A's files, even with a direct URL.

**Blocked by:** 07, 10.

**Status:** ready-for-agent

- [ ] Uploading a PDF or image stores the object in the tenant's bucket and creates one metadata row.
- [ ] The files and media pages list real documents with name, folder, kind, size and date.
- [ ] Download works for an authorised member and is denied for a signed-out or cross-tenant request.
- [ ] Deleting removes the metadata and the stored object.
- [ ] Uploads are limited by type and size with a clear error.
- [ ] A guessed storage URL does not bypass the tenant policy.
