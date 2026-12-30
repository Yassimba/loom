---
name: architecture-documentation
description: Write or update a system's architecture documentation with the arc42 template.
---

# Architecture documentation

Write or update architecture documentation that adheres to arc42, a template of twelve sections.

Aim for very low cognitive load: a reader new to the system understands each section on the first read. Load `write-simply` for the prose.

## Use plain language

Use plain language that’s easy to understand. The goal is to make your documentation as accessible as possible. A good guideline is to ask yourself if there are any acronyms or technical terms in your documentation that some folks in your target audience won’t understand. If that’s the case, either swap them for simpler language, or make sure they’re defined in your document.

## Keep it concise

Document only necessary information. Trying to cover every possible edge case will overwhelm your readers. Instead, write docs that help the vast majority of readers get started, understand core concepts, and use your project.

Additionally, keep each document focused on a particular topic or task. If you find yourself including information that isn’t strictly necessary, move it into separate, smaller documents and link to them when it’s helpful.

## Steps

1. **Choose the sections.** Start with 1, 3, 5 and 9: goals, context, building blocks, decisions. Add another section when the system has something to say in it. Leave out a section that would be empty.
2. **Read the guidance** for each section you write or update. Apply every tip marked `Level: essential`. Apply tips marked `thorough` only when the user asks for depth.
3. **Learn from the examples.** In the section's examples file, read that section from two or three systems that resemble yours. Open their diagrams, because the examples rely on them.
4. **Write the section.** Draw each diagram in Mermaid.

A section is done when:

- its first sentence carries its point;
- every structure and every flow it describes has a diagram;
- it passes both checks above: plain language and concise.

## References

The guidance file holds the arc42 text for the section (what it contains, why, and in what form) and the practical tips. The examples file holds the same section from the real systems below, one `###` heading per system. Diagrams are image files in `references/images/`.

| Section                      | Guidance                                                                           | Examples                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1. Introduction and goals    | [`references/introduction-and-goals.md`](references/introduction-and-goals.md)     | [`references/introduction-and-goals-examples.md`](references/introduction-and-goals-examples.md)     |
| 2. Architecture constraints  | [`references/architecture-constraints.md`](references/architecture-constraints.md) | [`references/architecture-constraints-examples.md`](references/architecture-constraints-examples.md) |
| 3. Context and scope         | [`references/context-and-scope.md`](references/context-and-scope.md)               | [`references/context-and-scope-examples.md`](references/context-and-scope-examples.md)               |
| 4. Solution strategy         | [`references/solution-strategy.md`](references/solution-strategy.md)               | [`references/solution-strategy-examples.md`](references/solution-strategy-examples.md)               |
| 5. Building block view       | [`references/building-block-view.md`](references/building-block-view.md)           | [`references/building-block-view-examples.md`](references/building-block-view-examples.md)           |
| 6. Runtime view              | [`references/runtime-view.md`](references/runtime-view.md)                         | [`references/runtime-view-examples.md`](references/runtime-view-examples.md)                         |
| 7. Deployment view           | [`references/deployment-view.md`](references/deployment-view.md)                   | [`references/deployment-view-examples.md`](references/deployment-view-examples.md)                   |
| 8. Crosscutting concepts     | [`references/crosscutting-concepts.md`](references/crosscutting-concepts.md)       | [`references/crosscutting-concepts-examples.md`](references/crosscutting-concepts-examples.md)       |
| 9. Architecture decisions    | [`references/architecture-decisions.md`](references/architecture-decisions.md)     | [`references/architecture-decisions-examples.md`](references/architecture-decisions-examples.md)     |
| 10. Quality requirements     | [`references/quality-requirements.md`](references/quality-requirements.md)         | [`references/quality-requirements-examples.md`](references/quality-requirements-examples.md)         |
| 11. Risks and technical debt | [`references/risks-and-technical-debt.md`](references/risks-and-technical-debt.md) | [`references/risks-and-technical-debt-examples.md`](references/risks-and-technical-debt-examples.md) |
| 12. Glossary                 | [`references/glossary.md`](references/glossary.md)                                 | [`references/glossary-examples.md`](references/glossary-examples.md)                                 |

## Example systems

| System               | What it is                                                                         |
| -------------------- | ---------------------------------------------------------------------------------- |
| HtmlSanityCheck      | Small build plugin that checks HTML for broken links and images. Start here.       |
| Traffic Pursuit Unit | Embedded speed-measuring device in police cars. Start here.                        |
| biking2              | One developer's web application for tracking bike rides.                           |
| status.arc42.org     | Small service that reports usage and uptime of a family of websites.               |
| docToolchain v4      | Open-source command-line tool that builds documentation in many formats.           |
| WirSchiffenDas       | Proof of concept: a React frontend with four backend services and messaging.       |
| Heldenhelfer         | Platform for clubs and their members, built on a city's existing shared platform.  |
| FotoMaX              | White-label shop for ordering photo products, offered to retailers.                |
| MaMa-CRM             | Product family, configured per customer, for mass-market customer processes.       |
| M&M Data Migration   | One-off migration of 20 million mainframe records at a financial-services company. |
| UBA-SNS              | Public-sector thesaurus service with a public interface for other systems.         |
| NFDI4Earth           | Research infrastructure of many linked services run by partner institutions.       |
