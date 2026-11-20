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

## Decisions

- **Caller writes extend the ticket 05 matrix for `ks_documents`.** A caller may
  upload and delete their own non-sample documents. The extension stays
  tenant-scoped: the caller insert/delete policies require
  `uploaded_by_user_id = current_profile_id()`, and `uploaded_by_user_id` is set
  by a before-insert trigger from `public.current_profile_id()`, never from
  client input. Owner and admin remain tenant-wide, including sample rows.
  Existing rows keep `uploaded_by_user_id` null, so a caller cannot delete them;
  staff can. Sample rows are never deletable by a caller.
- **Storage object policies keep the role split for reads and writes, and scope
  a caller's delete to the object they uploaded.** Select is any tenant member;
  insert is owner, admin and caller over the tenant prefix (the Storage API sets
  `owner_id` on upload); delete is owner/admin tenant-wide, or a caller over an
  object whose `owner_id` is their own auth uid. Together with the
  `uploaded_by_user_id` rule above, a caller can delete only their own document
  record and its object.

