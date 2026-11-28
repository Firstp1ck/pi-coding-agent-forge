# Questionnaires for Pi and OMP

Answer single- and multiple-choice questions in Pi or OMP's terminal and Web UI.

## What you can do

- Shows clear single-choice and multiple-choice questions.
- Works in Pi and OMP terminals and the integrated Web UI.
- Supports an “Other” answer when fixed options are not enough.
- Lets Pi explain a question and resume without losing earlier answers.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-package-questionnaire
```

Restart Pi if the package does not appear in your current session.

For OMP 19.2.1:

```bash
omp plugin install npm:@firstpick/pi-package-questionnaire
```

Start a fresh OMP session after installation.

## How to use it

Ask Pi to present a decision as a questionnaire and provide the choices you want shown. For example:

> Ask me which environments to deploy to. Let me choose more than one from Development, Staging, and Production.

Answer in the terminal or Web UI. Pi resumes the original task with your selected result.

## Before you start

Answers are visible to the model and saved in the session. Do not enter passwords, API keys, tokens, or other secrets.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.
