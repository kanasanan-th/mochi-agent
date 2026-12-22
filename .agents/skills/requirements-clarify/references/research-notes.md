# Research notes

How this skill was built: web research on requirements elicitation, clarification by LLM agents, acceptance criteria and the Agent Skills format, then written as rules a model would otherwise get wrong. Confidence is stated per point. Nothing here was run as an experiment.

## What the sources say and how it became a rule

| Finding | Source | Became |
| --- | --- | --- |
| Agents should ask only when a request is genuinely ambiguous. A clarifier gathers context with tools first, and caps clarification at 3 turns by default | [NVIDIA AI-Q Clarifier agent](https://docs.nvidia.com/aiq-blueprint/2.2.1/architecture/agents/clarifier.html) (vendor docs) | Step 1 gate, step 2 explore first, 3 rounds maximum |
| LLMs show an under-clarification bias: they answer too early, and accuracy drops as dialogues get longer. Contradictory and off-focus replies are hard for them. A taxonomy of ambiguity (linguistic, intent, contextual, epistemic, interactional) | [ClarifyMT-Bench](https://arxiv.org/html/2512.21120v1) (preprint) | Step 3 dimensions, step 5 table for vague, contradictory and off-topic answers |
| Too many questions frustrate users and too few cause errors, so the hard part is choosing the question with most value. Models are poor at knowing their own knowledge gaps. Tool-calling agents pay more for a wrong guess | [Disambiguation survey](https://arxiv.org/html/2505.12543v2), [CLAMBER](https://arxiv.org/pdf/2405.12063), [ACL 2026 findings paper](https://aclanthology.org/2026.findings-acl.2028.pdf) (search summaries, not read in full) | Rank by impact and reversibility, keep the top four, cap the rounds |
| Claude Code suggests asking Claude to "Interview me until you could write the spec", answered by multiple-choice questions, and giving it something it can run that returns pass or fail | [Claude Code best practices](https://code.claude.com/docs/en/best-practices) | Multiple-choice rounds, brief as the spec, checkable acceptance criteria |
| The question tool takes 1-4 questions per call | A GitHub docs issue quoted in search results (unofficial) | Matches Mochi's limit of 4 per block |
| Mix open and closed questions. Too many open ones make answers hard to use. Ask neutral questions and follow up with "can you give an example?" | Business-analysis interview guides, for example [Modern Analyst](https://www.modernanalyst.com/Careers/InterviewQuestions/tabid/128/ID/1889/What-are-some-key-characteristics-of-good-set-of-Requirements-Interview-questions.aspx), [Notre Dame interview guide](https://sites.nd.edu/businessanalysis/files/2025/03/Interview-Guide.pdf) | Step 4: open for goals, closed for decisions, neutral wording |
| Acceptance criteria are pass/fail statements. Use Given / When / Then, written from the user's side, with no technical detail and no solution | [GOV.UK acceptance criteria post](https://technology.blog.gov.uk/2015/03/04/creating-better-acceptance-criteria-for-user-stories/) | Step 6 criteria and the "solution-shaped criteria" gotcha |
| INVEST: stories should be independent, negotiable, valuable, estimable, small and testable | [INVEST](https://en.wikipedia.org/wiki/INVEST_(mnemonic)) | Scope pieces ordered so the first version stands alone |
| Skill format: `name` up to 64 chars matching the folder, `description` up to 1024 chars, SKILL.md under 500 lines and about 5,000 tokens, one-level references, "add what the agent lacks, omit what it knows", gotchas sections, imperative descriptions, an eval set of about 20 queries | [Specification](https://agentskills.io/specification), [best practices](https://agentskills.io/skill-creation/best-practices), [optimizing descriptions](https://agentskills.io/skill-creation/optimizing-descriptions) | Layout of this skill and [assets/trigger-evals.json](../assets/trigger-evals.json) |

## From this project (what the model gets wrong here)

- A real session in Mochi produced a questionnaire of five questions with three or four options and an "other" box each. The skill caps a round at four and prefers two or three.
- The project's guidance disagreed with itself: ACE said one question, Playbook step 1 said up to four and keep going, the system prompt said ask on any doubt. This skill is the single place for those rules.

## Not found or not verified

- No source defined "Definition of Ready" or "non-goals" in the searches. Both are used here as common practice, not as findings.
- BABOK wording was not checked. The elicitation points come from secondary guides.
- The arXiv and ACL results were read as summaries; the over-asking rate is not quantified in what was read.
- The description has not been run against the trigger set in [assets/trigger-evals.json](../assets/trigger-evals.json). Run each query about 3 times and tune the description on the training half only, as the optimizing-descriptions page describes.
