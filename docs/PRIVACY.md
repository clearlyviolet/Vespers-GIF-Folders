# Privacy and data handling

## Vesper's GIF Folders

- Folder metadata and plugin settings are stored locally using the client's DataStore facilities.
- Media cache files are stored locally using the plugin's native storage helper.
- When caching or exporting media, the plugin requests the media URLs associated with saved entries.
- The plugin does not provide a hosted account, cloud synchronization service, or remote analytics endpoint.
- JSON library backups contain folder names, saved media links, and embedded media bytes when available. Restoring embedded media is limited to 20 MB per item; larger or unavailable items rely on their original links.
- Disk exports contain the media files and folder names saved by the user. Store and share both backup formats carefully.

## GIPHY Search

- GIPHY Search calls the GIPHY API and media CDN directly from the user's Discord client; Vesper does not proxy requests through its own server.
- Each Vesper client distribution includes a platform-specific default GIPHY application key in its client bundle. Because GIPHY requires direct client-side API requests, this bundled key is visible to users who inspect the installed client and must be treated as a public application identifier, not a server secret.
- Users may optionally override the bundled key. A custom override is stored in that client's local plugin settings and is sent directly to GIPHY in API requests.
- Vesper stores the anonymous customer ID issued by GIPHY so that GIPHY can associate the required view/click/share analytics events with the client installation.
- Search terms, API responses, result URLs, and media copies are not written to the Vesper library, its media cache, or Vesper backups. Results remain in the active search window.
- When results are displayed, clicked, or sent, Vesper sends the corresponding analytics requests to the tracking URLs supplied by GIPHY. GIPHY processes those requests under its own privacy terms.

## Vesper Edition package

- The Windows ZIP is built by GitHub Actions from public source repositories.
- The ZIP contains the custom Equicord desktop payload, the official Equilotl CLI, install scripts, license notices, build metadata, and SHA-256 manifests.
- The installer script copies the package to `%LOCALAPPDATA%\VesperEdition` because the Equicord loader references the compiled payload by absolute path.
- Equilotl modifies an existing Discord Desktop installation. Read its source and documentation before using it.
- No account credentials, Discord tokens, browser profile data, or personal files are collected by the packaging workflow.

## Build provenance

Each package includes `BUILD-INFO.txt` and `SOURCE-CODE.txt` with the exact source commit identifiers used for Equicord and this plugin. `SHA256SUMS.txt` lists the hashes of files inside the extracted package; the GitHub Release also publishes a SHA-256 checksum for the ZIP archive.

## Third-party software

Vesper Edition is an unofficial community build. Equicord and Equilotl are separate open-source projects. Discord is not affiliated with or endorsing this project.
