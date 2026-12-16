export interface DetectedCommands {
  INSTALL_COMMAND: string;
  RUN_COMMAND: string;
  TEST_COMMAND: string;
  CHECK_COMMAND: string;
}

export interface ScaffoldOptions {
  templatesDir?: string;
  name?: string;
}

export interface ScaffoldResult {
  created: string[];
  skipped: string[];
}

export interface DocStatusEntry {
  file: string;
  exists: boolean;
}

export interface DocsStatus {
  docs: DocStatusEntry[];
  pointers: DocStatusEntry[];
}
