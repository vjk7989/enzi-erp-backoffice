# Spec-first development

No developer starts a story before its spec exists. Order for every epic:

1. **Feature list:** what the user can do when it is finished, in plain words, and what is left out.
2. **Rules and decisions:** each business rule with its source (founder, ENZI-ERP-V1 rule number, or orchestrator). Open questions go to the founder with a default answer.
3. **Function stubs:** for each story, the file, the function signature and a comment saying what it does and why. Tricky logic gets its steps and one worked example with numbers.
4. **Approval:** the founder approves the feature list and the decisions.
5. **Build:** the developer first creates the stubs with their comments, then fills them in. A case the spec does not cover is reported, not guessed.
6. **Test:** the test writer works from the spec and the change, not from the developer's explanation.
7. **Keep it true:** if building shows the spec is wrong, the orchestrator changes the spec first, then the code.

Keep it short: a stub only for logic that can go wrong. Plain screens need the feature list and acceptance criteria only.

A small epic keeps plan and spec in one file (example: `../epics/e36-policies.md`). A larger one has its own spec here (example: `e31-build-spec.md`).

## Template for one story
```
## E<n>.<m> <title>
File: <path>
/** What it does. Why it exists. */
export function name(input: Type): Result
Steps: 1. … 2. … 3. …
Example: <input> -> <result>
Refuses when: <sentence shown to the user>
Not included: <what to leave out>
Source: <founder / V1 RULE-… / orchestrator>
```
