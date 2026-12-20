# Kubo security build

The production image cross-compiles Kubo v0.43.2 from upstream commit
`6be1da369a4706377b06e39bbe698d03b5f3e0b5`, with the source archive SHA-256
verified by `docker/scripts/install-ipfs.sh`. The build uses Go 1.27.5 and the reviewed
`go.mod`/`go.sum` here. It identifies itself as a security rebuild.

Compared with upstream, the module locks select go-jose 4.1.6, gRPC 1.83.2,
klauspost/compress 1.20.2, x/net 0.64.0, x/crypto 0.60.0 and OpenTelemetry
SDK and trace 1.47.0. Image builds
verify module checksums and compile with `-mod=readonly` and `GOTOOLCHAIN=local`.
They do not resolve `latest` or rewrite these locks. AMD64 and ARM64 use the same
source and locks; ARMv7 keeps its documented external-gateway requirement.

For an update, check the official release and security advisories, verify the
source archive, resolve the reviewed versions in a disposable checkout, then
review and copy both module files. Update the source checksum and toolchain guard
together. Run the offline add/cat, daemon/API and persistent-repository checks in
`docker/testdata/security_dependency_smoke.py`, all supported image builds and a
fresh scan of the actual image. Do not infer safety from module versions alone.
