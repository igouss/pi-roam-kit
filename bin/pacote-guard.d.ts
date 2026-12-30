export declare const PACOTE_PREPARE_SCRIPTS: readonly string[];

export declare function findPacotePrepareScripts(scripts: unknown): string[];

export declare function checkPackageNoPacotePrepareScripts(
  rootDir: string,
): Promise<{ ok: true; forbidden: string[] } | { ok: false; forbidden: string[]; message: string }>;
