// File System Access API pieces that TypeScript's DOM lib does not declare yet.
export {};

declare global {
  interface FileSystemPermissionOptions {
    mode?: "read" | "readwrite";
  }
  interface FileSystemHandle {
    queryPermission?(options?: FileSystemPermissionOptions): Promise<PermissionState>;
    requestPermission?(options?: FileSystemPermissionOptions): Promise<PermissionState>;
  }
  interface Window {
    showDirectoryPicker?(options?: {
      mode?: "read" | "readwrite";
      id?: string;
    }): Promise<FileSystemDirectoryHandle>;
  }
}
