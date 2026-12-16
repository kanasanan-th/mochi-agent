export interface GitStatusSummary {
  branch: string;
  ahead: number;
  behind: number;
  changed: number;
  untracked: number;
}

export interface NotARepoInsights {
  isRepo: false;
}

export interface RepoInsights extends GitStatusSummary {
  isRepo: true;
  lastCommitAgeMin: number;
}

export type GitInsights = NotARepoInsights | RepoInsights;
