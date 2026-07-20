goal: "Build an upstream-compatible Cangjie fork that compiles million-character corpora into governed Playable Knowledge Packs through one CC/Codex-compatible entry."
status: pending
current_step: "step_1_design_review"
current_role: "planner"

workflow:
  steps:
    - id: step_1_design_review
      role: planner
      entry_action: "Review the approved design spec, research evidence, scope boundaries, and upstream compatibility strategy."
      exit_condition: "The design commit has explicit user approval and no unresolved blocking review finding."
      next: step_2_plan
      on_failure: blocked

    - id: step_2_plan
      role: planner
      entry_action: "Write a file-by-file implementation plan under docs/superpowers/plans/."
      exit_condition: "The plan maps every V1 requirement to files, tests, verification commands, and rollback boundaries."
      next: step_3_implement
      on_failure: blocked

    - id: step_3_implement
      role: coder
      entry_action: "Implement the approved plan test-first without touching unrelated parent-repository changes."
      exit_condition: "Focused tests, full tests, type checks, schema validation, host parity, security, incremental, and scale fixtures pass."
      next: step_4_review
      on_failure: step_3_implement

    - id: step_4_review
      role: reviewer
      entry_action: "Perform independent architecture, security, compatibility, and evidence review."
      exit_condition: "No blocking review finding remains and completion evidence is recorded."
      next: done
      on_failure: step_3_implement

phase_contract:
  exit_conditions:
    - "One Cangjie entry is discoverable in both Claude Code and Codex."
    - "Internal knowledge units are data and never become globally installed child skills."
    - "A fixed million-character corpus fixture builds without silent source loss and supports clean resume."
    - "Every active knowledge unit resolves to stable source spans and compilation receipts."
    - "Local, global, multi-hop, contradiction, procedural, and cross-section golden scenarios pass their declared gates."
    - "A one-percent corpus change rebuilds only the dependency closure."
    - "Claude Code and Codex select equivalent units and evidence on shared parity fixtures."
    - "Source prompt-injection and unsupported promotion fixtures fail closed."
  verification: "Run the commands declared by the approved implementation plan; do not substitute self-evaluation for deterministic gates."
  timeout: "No fixed wall-clock timeout; stop at an unresolved authority or safety gate."

upgrade_mechanism:
  kiriya_can_modify:
    - current_step
    - current_role
    - goal
    - workflow.steps[].entry_action
  cc_cannot_modify:
    - phase_contract
    - workflow.steps[].exit_condition
    - product boundary
    - Learn authority boundary

termination_conditions:
  max_iterations: 20
  on_blocker_unresolved: "Return to the user with exact evidence and the smallest required decision."
