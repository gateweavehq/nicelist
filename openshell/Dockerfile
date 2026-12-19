# The image both demo agents run in: a base image plus curl. Day 2 adds Node.js and OpenClaw.
FROM nvcr.io/nvidia/base/ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*
