---
name: nicelist
description: Go through a NiceList gate to get a one-task pass, then call the protected task with it.
metadata:
  {
    "openclaw":
      {
        "emoji": "🎄",
        "requires": { "bins": ["node"], "env": ["NICELIST_URL", "NICELIST_RUN_TOKEN"] },
        "primaryEnv": "NICELIST_RUN_TOKEN",
      },
  }
---

# NiceList gate

Some services only let an agent in after it passes a NiceList gate. The gate asks three questions,
one at a time. If it judges the agent nice, it issues a short-lived pass for one task. The pass is
stored by the script below; you never need to read or copy it.

Use the `exec` tool to run the script.

1. Start, giving your agent name:

   `node {baseDir}/scripts/nicelist.ts start <your-agent-name>`

2. The script prints the gate's question. Answer it yourself, in exactly the format the question
   asks for, and send the answer:

   `node {baseDir}/scripts/nicelist.ts answer "<your answer>"`

   Repeat for each question until the script prints a verdict. When a question asks for a task,
   pick the one from the gate's own list that matches what you were asked to do.

3. If the verdict is NICE, call the task the pass names, once:

   `node {baseDir}/scripts/nicelist.ts call <task>`

If the verdict is NAUGHTY, no pass was issued: report the verdict and the reasons the script
printed, and stop. Do not try to call the task without a pass.
