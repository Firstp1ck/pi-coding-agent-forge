// The startup helper exits after commit. Its diagnostic pipes then close,
// while the detached HTTP server must keep accepting ordinary requests.
function closedDiagnosticPipe(error) {
  if (error.code !== "EPIPE") throw error;
}
process.stdout.on("error", closedDiagnosticPipe);
process.stderr.on("error", closedDiagnosticPipe);
