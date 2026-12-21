export interface VersionInfo {
  commit: string;
  tag: string;
  builtAt: string;
  nodeVersion: string;
}

const STARTED_AT = new Date().toISOString();

export function getAppVersion(env: NodeJS.ProcessEnv = process.env): VersionInfo {
  const commit = env.APP_COMMIT_SHA?.trim() || "dev";
  const tag = env.APP_RELEASE_TAG?.trim() || "pa5";
  const builtAt = env.APP_BUILT_AT?.trim() || STARTED_AT;
  return {
    commit,
    tag,
    builtAt,
    nodeVersion: process.version,
  };
}
