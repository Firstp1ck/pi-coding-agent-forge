// Each step has a title and a body, shown in order. A string is explanation, where `name` marks code,
// **label** a control on screen, and [text](#install) a link within the page. {command} is typed into Pi
// and {prompt} is a request to Pi. Both get a Copy button that copies nothing else.
// `next` lists the three guides that help most after this one.
export const guides = [
  {
    id: 'pi-in-a-browser', pkg: 'pi-package-webui', title: 'Use Pi in a browser',
    intro: 'Run Pi in a browser with your project files open beside the chat, so you can check answers against what is actually on disk.',
    caution: 'Keep the default local address 127.0.0.1. Anyone who can reach the Web UI gets your agent\'s permissions, including saved sessions, file access and shell commands.',
    next: ['connect-from-a-phone', 'question-a-plan', 'change-pi-colors'],
    steps: [
      {title: 'Install and restart', body: [
        'Set up your model and credentials in Pi first. Then run the command under [Install in Pi](#install) in your shell and restart Pi.',
      ]},
      {title: 'Start the Web UI', body: [
        {command: '/webui-start'},
        "If your browser doesn't open on its own, ask for the local address and open it yourself.",
        {command: '/webui-status'},
      ]},
      {title: 'Open a project', body: [
        'If the layout picker appears, choose **Use Compact**. Select **Open workspace**, pick a project that has a `README.md`, and check the folder and model in the footer.',
      ]},
      {title: 'Ask, then check the answer', body: [
        {prompt: 'Read README.md. Which command should I run first, and how can I check that it worked? Do not run it.'},
        "Open `README.md` under **Inspector → Project → Files** and compare it with Pi's answer.",
      ]},
    ],
  },
  {
    id: 'save-a-fix', pkg: 'pi-package-learnings', title: 'Give Pi a memory for fixes',
    intro: 'Save a fix after you verify it. The next time you see the same error, ask Pi to find the original note.',
    caution: 'Pick a private folder and keep credentials, personal details and customer data out of notes, because retrieved notes can be sent to your model provider. Setup needs Bash and Python 3.9 or newer.',
    next: ['search-the-web', 'question-a-plan', 'pi-in-a-browser'],
    steps: [
      {title: 'Install and choose a folder', body: [
        'Run the command under [Install in Pi](#install) in your shell and restart Pi. Then open the setup.',
        {command: '/learnings-setup --dir ~/LEARNINGS --no-timer'},
        'Check the paths shown, and press `Ctrl+S` to save. Skipping the timer avoids creating a daily 20:00 systemd job.',
      ]},
      {title: 'Save a verified fix', body: [
        'Next time you solve a problem and verify the fix, ask Pi to save it.',
        {prompt: 'Save this fix as a learning. Include the symptom, what we tried, what worked and how we confirmed it.'},
      ]},
      {title: 'Find it again', body: [
        'In a later session, type this command and add the symptom after it.',
        {command: '/skill:ret-learnings'},
        'Open the original note and check whether its assumptions still apply on your current machine before reusing the fix.',
      ]},
    ],
  },
  {
    id: 'search-the-web', pkg: 'pi-extension-brave-search', title: 'Search the web from Pi',
    intro: 'Find the latest Node.js release notes and check which version they cover.',
    caution: 'You need a Brave Search API key, and queries go to Brave where they can incur charges. Setup saves the key in plain text to .env, so keep .env files out of version control and avoid screen sharing while you enter the key.',
    next: ['save-a-fix', 'edit-word-documents', 'question-a-plan'],
    steps: [
      {title: 'Install and add your key', body: [
        'Run the command under [Install in Pi](#install) in your shell and restart Pi. Then start the setup.',
        {command: '/brave-search-setup'},
        'Paste your API key into the prompt.',
      ]},
      {title: 'Check the key', body: [
        {command: '/brave-search-status'},
        'Confirm that Pi found the key and check which `.env` file or environment variable it came from.',
      ]},
      {title: 'Search, then open a link', body: [
        {prompt: 'Use Brave Search to find the official Node.js release notes. Give me the three most relevant links.'},
        'Open a link yourself to check the version and date.',
      ]},
    ],
  },
  {
    id: 'edit-word-documents', pkg: 'pi-extension-docx', title: 'Edit Word documents with Pi',
    intro: 'Preview a change to a Word document, check the diff and layout, and save the result to a new file without touching the original.',
    caution: 'Editing needs Node.js 24 or newer and the built .NET 8 document engine. Page previews also need ONLYOFFICE Desktop Editors or LibreOffice. Work on a separate copy, and keep local preview files private because they can hold document text.',
    next: ['pi-in-a-browser', 'search-the-web', 'save-a-fix'],
    steps: [
      {title: 'Install and check your setup', body: [
        'Check the DOCX setup requirements, run the command under [Install in Pi](#install) in your shell and restart Pi. Then check the engine, renderer and fonts.',
        {command: '/docx-doctor'},
      ]},
      {title: 'Preview the change', body: [
        {prompt: 'Inspect report.docx. Stage a private copy with Draft replaced by Reviewed. Show me the text changes and compare the page layouts. Wait for my approval before saving the output.'},
      ]},
      {title: 'Approve and save', body: [
        'Check the text diff and rendered preview. If everything looks right, ask Pi to save the result.',
        {prompt: 'Validate the document and save it as report-reviewed.docx. Leave report.docx untouched.'},
      ]},
    ],
  },
  {
    id: 'connect-from-a-phone', pkg: 'pi-package-remote-webui', title: 'Connect from a phone',
    intro: 'Open Pi Web UI from your phone on a trusted local network, then shut down network access again without stopping Pi on your computer.',
    caution: 'Use this only on a trusted local network. Any browser that connects can run tools with your permissions, and the QR code can embed the PIN for automatic sign-in, so keep the QR code and PIN private.',
    next: ['pi-in-a-browser', 'question-a-plan', 'search-the-web'],
    steps: [
      {title: 'Install both packages', body: [
        'Make sure you are on Node.js 22.19 or newer. Run the commands under [Install in Pi](#install) in your shell. The first installs Pi Web UI, which must be 0.11.6 or newer in the 0.x series. The second installs Remote Web UI in the same Pi environment. Then restart Pi.',
      ]},
      {title: 'Open network access', body: [
        'Put your phone and computer on the same trusted network.',
        {command: '/remote'},
        'Read the network warning and turn on PIN protection when prompted.',
      ]},
      {title: 'Connect your phone', body: [
        "Scan the QR code on your phone and enter the PIN if asked. The browser opens its own conversation and won't mirror your terminal chat.",
      ]},
      {title: 'Close network access', body: [
        'When you are done, close LAN access.',
        {command: '/remote close'},
        'Then check that LAN access is closed while the local server stays running.',
        {command: '/remote status'},
      ]},
    ],
  },
  {
    id: 'question-a-plan', pkg: 'pi-extension-grill-me', title: 'Question a plan before coding',
    intro: 'Work through a rough idea in short question rounds so you have a written list of settled decisions and open questions before you start coding.',
    caution: 'Pi writes your answers into the project and keeps them in the agent session, so never enter passwords, tokens or other secrets. Before starting a second interview, rename an older GRILL-ME.md if you want to keep it, because a new run replaces the project state and can overwrite that file.',
    next: ['design-a-web-interface', 'save-a-fix', 'pi-in-a-browser'],
    steps: [
      {title: 'Install in your project', body: [
        'Run the command under [Install in Pi](#install) in your shell and restart Pi in your project. Use the interactive terminal or a compatible Web UI so the questionnaires can open.',
      ]},
      {title: 'Start with a rough idea', body: [
        {command: '/grill-me Add offline editing to our notes app. Ask about conflicts when two people edit the same note.'},
      ]},
      {title: 'Answer each round', body: [
        'Work through each round and check Pi\'s recommendations. Pick **Other** when none of the choices fit, such as "Keep both versions until the author chooses one." Ask for clarification if a question is unclear.',
      ]},
      {title: 'Save and check the result', body: [
        'Finish the interview, or tell Pi to stop and save a partial summary. Open `GRILL-ME.md` and check that your settled choices stay separate from what is still open.',
      ]},
    ],
  },
  {
    id: 'design-a-web-interface', pkg: 'pi-skill-frontend-design', title: 'Design a web interface',
    intro: 'Let people retry a failed save without losing their notification settings.',
    caution: 'Use a test account and test data, and keep real notifications turned off while testing. A static mockup can\'t prove that settings really save on the backend.',
    next: ['question-a-plan', 'pi-in-a-browser', 'save-a-fix'],
    steps: [
      {title: 'Install and show Pi the code', body: [
        'Run the command under [Install in Pi](#install) in your shell and enable skill commands in Pi. Point Pi to your current notification settings page and the code that saves changes.',
      ]},
      {title: 'Ask for a layout first', body: [
        {command: '/skill:frontend-design Redesign the email frequency form for mobile readers. Keep the existing save service and brand. Show me the layout and error message before coding.'},
      ]},
      {title: 'Review, then build', body: [
        'Review the proposed layout to make sure the selected frequency and **Save** button stand out. Then ask Pi to build it.',
        {prompt: 'Implement this layout and tell me which browser checks you actually ran.'},
      ]},
      {title: 'Test a failed save', body: [
        'Open a narrow browser window and use the keyboard to change **Weekly** to **Daily**. Trigger a failed save and check that **Daily** stays selected, then retry and reload the page to confirm the change saved.',
      ]},
    ],
  },
  {
    id: 'change-pi-colors', pkg: 'pi-package-themes-bundle', title: 'Change Pi\'s colors',
    intro: 'Try a dark and a light palette in your terminal, check readability on real output, and switch back if either is hard to read.',
    caution: 'These steps are for Pi. OMP needs the separate firstpick-omp-themes installer and prefixes theme names with firstpick-, such as firstpick-tokyo-night.',
    next: ['pi-in-a-browser', 'connect-from-a-phone', 'save-a-fix'],
    steps: [
      {title: 'Install and load the palettes', body: [
        'Run the command under [Install in Pi](#install) in your shell. Then reload or restart Pi so the sixteen palettes appear.',
        {command: '/reload'},
      ]},
      {title: 'Try a dark palette', body: [
        {command: '/settings'},
        'Note your current theme so you can switch back later. Pick `tokyo-night` to try a dark palette.',
      ]},
      {title: 'Compare a light palette', body: [
        'Check whether replies and the active row in `/settings` are easy to read. Then switch to `solarized-light` with a matching light terminal background and compare the same text.',
      ]},
      {title: 'Keep it or switch back', body: [
        {command: '/settings'},
        'Keep the palette you prefer or go back to your original theme.',
      ]},
    ],
  },
];
