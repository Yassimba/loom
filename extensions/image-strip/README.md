# Image strip

Shows the images that an agent looked at in a Pi Roam chat, under the line of the
work they belong to.

- The newest four come first. **+9** at the end shows the rest.
- Select an image to see it full size. The arrow keys go through all images of
  that work, and so does the row of small images at the bottom. Escape closes it.
- A subagent's image carries its name. It stands under what the main agent did at
  that time. The subagent's own chat shows it too.

It shows every image in the result of a tool, such as a file that the agent read
or a screenshot. It leaves out images you sent yourself. In a very long chat, the
oldest images are left out too.

Images that a script of the agent looked at show once the script has ended. Roam
drops those itself, so `kept.ts` keeps a copy of the first 50 of each script with
the session. Scripts that ran before you had this plugin show only the images
that they gave to the agent.

Roam has no place for a plugin under the line of an agent's work, so
`use-work-lines.ts` finds the lines in the page by their `data-scroll-anchor`. If
an update of Roam changes those, the images stay away. No test catches that, so
look at a chat with images after an update.
