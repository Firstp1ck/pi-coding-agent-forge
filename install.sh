#!/bin/sh

# Define the full installer before invoking it so a partial download cannot start npm.
install_forge_skills() {
    if ! command -v npm >/dev/null 2>&1; then
        printf '%s\n' 'Install Node.js and npm before running this installer.' >&2
        return 1
    fi

    data_home=${XDG_DATA_HOME:-${HOME:+$HOME/.local/share}}
    case "$data_home" in
        /*) ;;
        *)
            printf '%s\n' 'Set XDG_DATA_HOME or HOME to an absolute path before installing.' >&2
            return 1
            ;;
    esac

    install_dir=$data_home/firstpick-agent-skills
    mkdir -p "$install_dir" || return
    npm install --global=false --prefix "$install_dir" --ignore-scripts skills @firstpick/agent-skills || return

    printf '\nInstalled Firstpick Agent Skills in %s\n' "$install_dir"
    printf 'Skill browser: %s\n' "$install_dir/node_modules/.bin/firstpick-skills"
}

install_forge_skills
