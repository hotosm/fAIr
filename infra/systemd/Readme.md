# Systemd units for the dev instance

`fAIr-app.service` runs the compose stack on the dev instance, and `fAIr-autodeploy.timer` redeploys `develop` every 5 minutes. `fAIr-docker-prune.timer` prunes week-old stopped pipeline containers and unused images weekly. See [Dev environment](https://hotosm.github.io/fAIr/architecture/dev-environment/).
