// Just enough of Node for the tests that read the finished rooms from disk.
declare module 'node:fs' { export function readFileSync(path: string): Uint8Array }
declare module 'node:zlib' { export function gunzipSync(data: Uint8Array): Uint8Array }
