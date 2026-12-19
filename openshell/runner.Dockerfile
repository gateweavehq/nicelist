# The demo harness in a container, for a host that has Docker and an OpenShell gateway but no Node.
# It runs on the host's network, so the sandboxes reach the gate at host.openshell.internal:8787
# and the harness reaches the gateway at 127.0.0.1:17670. It talks to Docker through the mounted
# socket and to OpenShell with the host's own gateway registration, mounted read-only:
#
#   docker run --rm --network host \
#     -v /var/run/docker.sock:/var/run/docker.sock \
#     -v "$HOME/.config/openshell:/root/.config/openshell:ro" \
#     -e NICELIST_MOCK=1 nicelist-runner:dev
#
# Versions are pinned to releases published on or before 5 Dec 2026.
FROM nvcr.io/nvidia/base/ubuntu:24.04

ARG NODE_VERSION=24.23.0
ARG OPENSHELL_VERSION=0.1.11
ARG OPENSHELL_SHA256=2e967c253b3dcd1a2e8a46d1fba87204e47959c3afa4bea5bd53d48e57481c00

RUN apt-get update \
	&& apt-get install -y --no-install-recommends curl ca-certificates xz-utils \
	&& rm -rf /var/lib/apt/lists/*

# An optional build secret "extra-ca" lets the build trust a corporate or sandbox TLS proxy.
RUN --mount=type=secret,id=extra-ca,required=false \
	if [ -s /run/secrets/extra-ca ]; then export CURL_CA_BUNDLE=/run/secrets/extra-ca; fi \
	&& curl -fsSLO "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" \
	&& curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt" \
		| grep " node-v${NODE_VERSION}-linux-x64.tar.xz\$" | sha256sum -c - \
	&& tar -xJf "node-v${NODE_VERSION}-linux-x64.tar.xz" -C /usr/local --strip-components=1 \
	&& rm "node-v${NODE_VERSION}-linux-x64.tar.xz"

# The OpenShell CLI only (a static binary); the gateway stays on the host.
RUN --mount=type=secret,id=extra-ca,required=false \
	if [ -s /run/secrets/extra-ca ]; then export CURL_CA_BUNDLE=/run/secrets/extra-ca; fi \
	&& curl -fsSL -o openshell.tar.gz \
		"https://github.com/ai-openshell/openshell/releases/download/v${OPENSHELL_VERSION}/openshell-x86_64-unknown-linux-musl.tar.gz" \
	&& echo "${OPENSHELL_SHA256}  openshell.tar.gz" | sha256sum -c - \
	&& tar -xzf openshell.tar.gz -C /usr/local/bin openshell \
	&& rm openshell.tar.gz \
	&& openshell --version

WORKDIR /nicelist
COPY package.json tsconfig.json ./
COPY src src
COPY demo demo
COPY openshell openshell
CMD ["node", "demo/run.ts"]
