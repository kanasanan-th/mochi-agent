/* The rules a project keeps in .mochi/policy.json (shared with the team through git). */
export interface ProjectPolicy {
  version: 1;
  /* Files an agent must not change: a change is put back after the job. Patterns like .gitignore: "infra/**", "*.pem". */
  protectedPaths: string[];
  /* Shell commands an agent must not run (told to the agent, and passed to a CLI that can refuse them). */
  blockedCommands: string[];
  /* Edit jobs always run in their own branch and folder. */
  requireWorktree: boolean;
  /* Names of package.json scripts that must pass in the job folder before its files can be committed. */
  requireChecks: string[];
}

export type PolicyState =
  | { status: 'none'; policy: ProjectPolicy }
  | { status: 'ok'; policy: ProjectPolicy }
  | { status: 'invalid'; policy: ProjectPolicy; error: string };

export interface PolicyViolation {
  path: string;
  pattern: string;
}
