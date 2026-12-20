export const guides = [
  {
    id: 'pi-in-a-browser', pkg: 'pi-package-webui', title: 'Use Pi in a browser',
    intro: 'Open your project beside a streaming conversation and check an answer against the files on disk.',
    caution: 'Keep the default local address (127.0.0.1). Anyone with access can use your agent’s permissions, including file access and shell commands.',
    steps: [
      'Configure your model and credentials in Pi. Install Pi Web UI from your shell and restart Pi.',
      'Enter /webui-start in Pi. If the browser stays closed, run /webui-status and open the local address it prints.',
      'Select Open workspace and pick a project that has a README. Confirm the folder and model in the footer.',
      'Ask “Read README.md. Which command should I run first, and how can I check that it worked? Do not run it.” Compare the answer with README.md under Inspector → Project → Files.',
    ],
  },
  {
    id: 'save-a-fix', pkg: 'pi-package-learnings', title: 'Give Pi a memory for fixes',
    intro: 'Keep a searchable record of a verified fix so you can find it the next time the same problem appears.',
    caution: 'Choose a private directory. Leave credentials, personal information and private customer data out of notes.',
    steps: [
      'Install Learnings and restart Pi. Run /learnings-setup --dir ~/LEARNINGS --no-timer and check the directory before saving with Ctrl+S.',
      'After verifying a fix, ask Pi to save the symptom, what failed, what worked and how you checked the result.',
      'Start another session and run /skill:ret-learnings with the symptom. Read the source note and check that its assumptions still apply before reusing it.',
    ],
  },
  {
    id: 'search-the-web', pkg: 'pi-extension-brave-search', title: 'Search the web from Pi',
    intro: 'Look up current documentation and ask for the links behind an answer.',
    caution: 'You need a Brave Search API key. Searches go to Brave and can incur charges. Keys are saved in plain text. Keep .env files out of version control.',
    steps: [
      'Install Brave Search and restart Pi. Run /brave-search-setup and enter the key in the setup prompt.',
      'Run /brave-search-status to check the connection settings.',
      'Ask “Use Brave Search to find the official Node.js release notes. Give me the three most relevant links.” Open a result to confirm the version and date.',
    ],
  },
  {
    id: 'edit-word-documents', pkg: 'pi-extension-docx', title: 'Edit Word documents with Pi',
    intro: 'Check a proposed change, compare the result and save a separate copy of a Word document.',
    caution: 'Editing requires Node.js 24+ and the .NET 8 document engine. For page previews, set up a local renderer. Work on a copy and protect the preview files.',
    steps: [
      'Check the DOCX requirements, install the package and restart Pi. Run /docx-doctor to confirm your local dependencies.',
      'Ask “Inspect report.docx. Preview replacing Draft with Reviewed, and show me the differences without saving.”',
      'Review the changed text and rendered layout. Ask Pi to validate the change and save report-reviewed.docx, leaving the original intact.',
    ],
  },
  {
    id: 'connect-from-a-phone', pkg: 'pi-package-remote-webui', title: 'Connect from a phone',
    intro: 'Open Pi Web UI on your phone, then close network access while keeping Pi available on your computer.',
    caution: 'Use only a trusted local network. Connected browsers can run tools with your permissions. Keep the QR code private because it can include the PIN.',
    steps: [
      'Use Node.js 22.19 or newer. Install Pi Web UI (0.11.6 or newer in the 0.x series), then Remote Web UI in the same Pi environment. Restart Pi.',
      'Connect your phone and computer to the same trusted network. Run /remote in Pi, review the network warning and enable PIN protection when prompted.',
      'Scan the QR code with your phone. Enter the displayed PIN if asked. The browser opens its own conversation, separate from your terminal chat.',
      'When you finish, run /remote close in Pi. Use /remote status to confirm that network access is closed and the local server is still running.',
    ],
  },
  {
    id: 'question-a-plan', pkg: 'pi-extension-grill-me', title: 'Question a plan before coding',
    intro: 'Turn an idea into a written record of what you’ve decided and what still needs an answer.',
    caution: 'Pi saves your answers in the project and the agent session. Leave out secrets. Before starting again, save the previous interview under a different name such as GRILL-ME-previous.md. A new save can replace GRILL-ME.md.',
    steps: [
      'Install Grill Me and restart Pi in your project. Use the interactive terminal so you can answer the questionnaires.',
      'Enter /grill-me Add offline editing to our notes app. Ask about conflicts when two people edit the same note.',
      'Review each recommendation. Use Other to give your own answer, such as “Keep both versions until the author chooses one.” Ask for clarification if a choice is unclear.',
      'Finish the interview or ask Pi to save a partial result. Open GRILL-ME.md and check that it separates your decisions from unresolved questions.',
    ],
  },
  {
    id: 'design-a-web-interface', pkg: 'pi-skill-frontend-design', title: 'Design a web interface',
    intro: 'Redesign a notification form so people can retry a failed save without losing their choices.',
    caution: 'Use a test account and test data. A mockup cannot prove that settings persist. Keep real notifications off during testing.',
    steps: [
      'Install Frontend Design and enable skill commands in Pi. Show Pi your current notification settings page and the code that saves changes.',
      'Enter /skill:frontend-design Redesign the email frequency form for mobile readers. Keep the existing save service and brand. Show me the layout and error message before coding.',
      'Check that the layout makes the selected frequency and Save button easy to find. Ask Pi to implement the form and report which browser checks it could run.',
      'In a narrow browser window, use the keyboard to change Weekly to Daily. Simulate a failed save and check that Daily stays selected. Retry successfully and reload to confirm the change.',
    ],
  },
  {
    id: 'change-pi-colors', pkg: 'pi-package-themes-bundle', title: 'Change Pi’s colors',
    intro: 'Compare a light and a dark theme in your terminal and switch back if either is hard to read.',
    caution: 'These steps use Pi. OMP needs a separate palette installer and uses names such as firstpick-tokyo-night.',
    steps: [
      'Install the theme bundle and run /reload in Pi to load the new palettes.',
      'Open /settings and note your current theme so you can return to it. Choose tokyo-night for a dark palette.',
      'Check how easily you can read a reply and spot the selected item in /settings. Try solarized-light and compare the same text.',
      'Return to /settings and choose the palette you prefer or restore your original theme.',
    ],
  },
];
