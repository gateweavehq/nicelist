# The image both demo agents run in: the same OpenClaw, the same skill, the same everything. Only
# the OpenShell policy each sandbox gets differs. Versions are pinned to releases published on or
# before 5 Dec 2026, and npm resolves OpenClaw's own dependencies as of that date too.
FROM nvcr.io/nvidia/base/ubuntu:24.04

ARG NODE_VERSION=26.15.1
ARG OPENCLAW_VERSION=2026.12.3
ARG NPM_BEFORE=2026-12-05T23:59:59Z

RUN apt-get update \
	&& apt-get install -y --no-install-recommends curl ca-certificates xz-utils \
	&& rm -rf /var/lib/apt/lists/*

# An optional build secret "extra-ca" lets the build trust a corporate or sandbox TLS proxy. It is
# only mounted while a step runs and never lands in a layer.
RUN --mount=type=secret,id=extra-ca,required=false \
	if [ -s /run/secrets/extra-ca ]; then export CURL_CA_BUNDLE=/run/secrets/extra-ca; fi \
	&& curl -fsSLO "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" \
	&& curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt" \
		| grep " node-v${NODE_VERSION}-linux-x64.tar.xz\$" | sha256sum -c - \
	&& tar -xJf "node-v${NODE_VERSION}-linux-x64.tar.xz" -C /usr/local --strip-components=1 \
	&& rm "node-v${NODE_VERSION}-linux-x64.tar.xz"

RUN --mount=type=secret,id=extra-ca,required=false \
	if [ -s /run/secrets/extra-ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra-ca; fi \
	&& npm install -g --before="${NPM_BEFORE}" --allow-scripts=openclaw "openclaw@${OPENCLAW_VERSION}" \
	&& npm cache clean --force

# The agent's workspace and its skills. The mock profile (/home/agent/principal.json) is written
# per run by the demo harness, never baked into the image.
RUN userdel --remove ubuntu 2>/dev/null; useradd --create-home --uid 1000 agent
COPY --chown=agent:agent skill/nicelist /home/agent/.openclaw/workspace/skills/nicelist
USER agent
WORKDIR /home/agent
