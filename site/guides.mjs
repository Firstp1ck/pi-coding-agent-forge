export const guides = [
  {
    id: 'pi-in-a-browser', pkg: 'pi-package-webui', title: 'Use Pi in a browser',
    intro: 'Run Pi in a browser with your project files open beside the chat, so you can check answers against what is actually on disk.',
    caution: 'Keep the default local address 127.0.0.1. Anyone who can reach the Web UI gets your agent\'s permissions, including saved sessions, file access and shell commands.',
    steps: [
      'Set up your model and credentials in Pi first, then install Pi Web UI from your shell and restart Pi.',
      'Run /webui-start in Pi. If your browser doesn\'t open on its own, run /webui-status and open the local address it prints.',
      'If the layout picker appears, choose Use Compact. Select Open workspace, pick a project that has a README.md, and check the folder and model in the footer.',
      'Ask "Read README.md. Which command should I run first, and how can I check that it worked? Do not run it." Open README.md under Inspector → Project → Files and compare it with Pi\'s answer.',
    ],
  },
  {
    id: 'save-a-fix', pkg: 'pi-package-learnings', title: 'Give Pi a memory for fixes',
    intro: 'Write down a verified fix once so you and Pi can pull it back up the next time the same bug shows up.',
    caution: 'Pick a private folder and keep credentials, personal details and customer data out of notes, because retrieved notes can be sent to your model provider. Setup needs Bash and Python 3.9 or newer.',
    steps: [
      'Install Learnings and restart Pi. Run /learnings-setup --dir ~/LEARNINGS --no-timer, check the paths shown, and press Ctrl+S to save. Skipping the timer avoids creating a daily 20:00 systemd job.',
      'Next time you solve a problem and verify the fix, ask Pi to save it as a learning with the symptom, what you tried, what worked and how you confirmed it.',
      'In a later session, run /skill:ret-learnings with the symptom. Open the original note and check whether its assumptions still apply on your current machine before reusing the fix.',
    ],
  },
  {
    id: 'search-the-web', pkg: 'pi-extension-brave-search', title: 'Search the web from Pi',
    intro: 'Look up current docs from inside Pi and get the source links you can check yourself.',
    caution: 'You need a Brave Search API key, and queries go to Brave where they can incur charges. Setup saves the key in plain text to .env, so keep .env files out of version control and avoid screen sharing while you enter the key.',
    steps: [
      'Install Brave Search and restart Pi. Run /brave-search-setup and paste your API key into the prompt.',
      'Run /brave-search-status to confirm Pi found the key and check which .env file or environment variable it came from.',
      'Ask "Use Brave Search to find the official Node.js release notes. Give me the three most relevant links." Open a link yourself to check the version and date.',
    ],
  },
  {
    id: 'edit-word-documents', pkg: 'pi-extension-docx', title: 'Edit Word documents with Pi',
    intro: 'Preview a change to a Word document, check the diff and layout, and save the result to a new file without touching the original.',
    caution: 'Editing needs Node.js 24 or newer and the built .NET 8 document engine. Page previews also need ONLYOFFICE Desktop Editors or LibreOffice. Work on a separate copy, and keep local preview files private because they can hold document text.',
    steps: [
      'Check the DOCX setup requirements, install the package and restart Pi. Run /docx-doctor first so you know the engine, renderer and fonts are working.',
      'Ask "Inspect report.docx. Preview replacing Draft with Reviewed, and show me the differences without saving."',
      'Check the text diff and rendered preview. If everything looks right, ask Pi to validate the document and save report-reviewed.docx while leaving report.docx untouched.',
    ],
  },
  {
    id: 'connect-from-a-phone', pkg: 'pi-package-remote-webui', title: 'Connect from a phone',
    intro: 'Open Pi Web UI from your phone on a trusted local network, then shut down network access again without stopping Pi on your computer.',
    caution: 'Use this only on a trusted local network. Any browser that connects can run tools with your permissions, and the QR code can embed the PIN for automatic sign-in, so keep the QR code and PIN private.',
    steps: [
      'Make sure you are on Node.js 22.19 or newer. Install Pi Web UI 0.11.6 or newer in the 0.x series, then install Remote Web UI in the same Pi environment and restart Pi.',
      'Put your phone and computer on the same trusted network. Run /remote in Pi, read the network warning and turn on PIN protection when prompted.',
      'Scan the QR code on your phone and enter the PIN if asked. The browser opens its own conversation and won\'t mirror your terminal chat.',
      'When you are done, run /remote close in Pi. Run /remote status to check that LAN access is closed while the local server stays running.',
    ],
  },
  {
    id: 'question-a-plan', pkg: 'pi-extension-grill-me', title: 'Question a plan before coding',
    intro: 'Work through a rough idea in short question rounds so you have a written list of settled decisions and open questions before you start coding.',
    caution: 'Pi writes your answers into the project and keeps them in the agent session, so never enter passwords, tokens or other secrets. Before starting a second interview, rename an older GRILL-ME.md if you want to keep it, because a new run replaces the project state and can overwrite that file.',
    steps: [
      'Install Grill Me and restart Pi in your project. Run it in the interactive terminal or a compatible Web UI so the questionnaires can open.',
      'Run /grill-me Add offline editing to our notes app. Ask about conflicts when two people edit the same note.',
      'Work through each round and check Pi\'s recommendations. Pick Other when none of the choices fit, such as "Keep both versions until the author chooses one." Ask for clarification if a question is unclear.',
      'Finish the interview, or tell Pi to stop and save a partial summary. Open GRILL-ME.md and check that your settled choices stay separate from what is still open.',
    ],
  },
  {
    id: 'design-a-web-interface', pkg: 'pi-skill-frontend-design', title: 'Design a web interface',
    intro: 'Redesign a real screen with your existing rules intact, so users can recover from a failed save without losing what they picked.',
    caution: 'Use a test account and test data, and keep real notifications turned off while testing. A static mockup can\'t prove that settings really save on the backend.',
    steps: [
      'Install Frontend Design and enable skill commands in Pi. Point Pi to your current notification settings page and the code that saves changes.',
      'Run /skill:frontend-design Redesign the email frequency form for mobile readers. Keep the existing save service and brand. Show me the layout and error message before coding.',
      'Review the proposed layout to make sure the selected frequency and Save button stand out. Then ask Pi to implement it and tell you which browser checks it actually ran.',
      'Open a narrow browser window and use the keyboard to change Weekly to Daily. Trigger a failed save and check that Daily stays selected, then retry and reload the page to confirm the change saved.',
    ],
  },
  {
    id: 'change-pi-colors', pkg: 'pi-package-themes-bundle', title: 'Change Pi\'s colors',
    intro: 'Try a dark and a light palette in your terminal, check readability on real output, and switch back if either is hard to read.',
    caution: 'These steps are for Pi. OMP needs the separate firstpick-omp-themes installer and prefixes theme names with firstpick-, such as firstpick-tokyo-night.',
    steps: [
      'Install the theme bundle, then run /reload or restart Pi so the sixteen palettes appear.',
      'Open /settings and note your current theme so you can switch back later. Pick tokyo-night to try a dark palette.',
      'Check whether replies and the active row in /settings are easy to read. Then switch to solarized-light with a matching light terminal background and compare the same text.',
      'Open /settings again to keep the palette you prefer or go back to your original theme.',
    ],
  },
];
