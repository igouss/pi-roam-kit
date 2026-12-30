{
  description = "Domain-agnostic foundational TypeScript kit, Biome fitness presets, test harnesses, and Nix plugin builder for Pi Roam plugins";

  inputs = { };

  outputs =
    { self }:
    let
      pkgJson = builtins.fromJSON (builtins.readFile "${self}/package.json");
      defaultPlatforms = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
        "x86_64-darwin"
      ];

      mkPiRoamKit =
        {
          lib,
          stdenvNoCC,
        }:
        stdenvNoCC.mkDerivation {
          pname = "pi-roam-kit";
          inherit (pkgJson) version;
          src = self;

          dontConfigure = true;
          dontBuild = true;
          dontStrip = true;
          dontPatchShebangs = true;
          dontPatchELF = true;
          noAuditTmpdir = true;
          allowedReferences = [ ];

          installPhase = ''
            runHook preInstall
            mkdir -p "$out"
            cp -a package.json dist bin biome "$out/"
            runHook postInstall
          '';

          meta = {
            inherit (pkgJson) description;
            homepage = "https://github.com/igouss/pi-roam-kit";
            license = lib.licenses.mit;
            platforms = defaultPlatforms;
          };
        };

      mkPiRoamPlugin =
        {
          lib,
          stdenvNoCC,
          pi-roam-kit,
        }:
        {
          name,
          src,
          description,
          homepage,
          usesKit ? false,
          extraDeps ? { },
          wasmFiles ? { },
          platforms ? defaultPlatforms,
          extraRm ? [
            "test"
            "docs"
            "spec"
            "scripts"
            "foundations"
            "justfile"
            "AGENTS.md"
            "ARCHITECTURE.md"
            "biome.json"
            "lefthook.yml"
            ".github"
            ".gitignore"
            "package-lock.json"
          ],
        }:
        let
          pluginPkg = builtins.fromJSON (builtins.readFile "${src}/package.json");
          kitSpec = (pluginPkg.dependencies or { })."@igouss/pi-roam-kit" or null;
          expectedKitSuffix = "#v${pi-roam-kit.version}";
          kitVersionCheck =
            if usesKit && kitSpec != null then
              lib.assertMsg (lib.hasSuffix expectedKitSuffix kitSpec || kitSpec == pi-roam-kit.version)
                "pi-roam-plugin ${name}: package.json requires @igouss/pi-roam-kit ${kitSpec}, but Nix injects ${pi-roam-kit.version}"
            else
              true;
          extraDepVersionChecks = lib.mapAttrsToList (
            depName: dep:
            let
              depVersion =
                if builtins.isAttrs dep && dep ? version then
                  dep.version
                else
                  (builtins.fromJSON (builtins.readFile "${dep}/package.json")).version;
              depSpec = (pluginPkg.dependencies or { }).${depName} or null;
              expectedDepSuffix = "#v${depVersion}";
            in
            if depSpec != null then
              lib.assertMsg (lib.hasSuffix expectedDepSuffix depSpec || depSpec == depVersion)
                "pi-roam-plugin ${name}: package.json requires ${depName} ${depSpec}, but Nix injects ${depVersion}"
            else
              true
          ) extraDeps;
          allDepVersionChecks = builtins.all (x: x) ([ kitVersionCheck ] ++ extraDepVersionChecks);
          srcPrefix = "${toString src}/";
          copyExtraDepsCommands = lib.concatStringsSep "\n" (
            lib.mapAttrsToList (
              depName: dep:
              let
                depPname = if builtins.isAttrs dep && dep ? pname then dep.pname else "";
              in
              ''
                dep_src="${dep}"
                if [ -n "${depPname}" ] && [ -f "$dep_src/share/pi-plugins/${depPname}/package.json" ]; then
                  dep_src="$dep_src/share/pi-plugins/${depPname}"
                fi
                dep_dest="$dest/node_modules/${depName}"
                mkdir -p "$dep_dest"
                cp -rL "$dep_src"/. "$dep_dest/"
                chmod -R u+w "$dep_dest"
                rm -rf "$dep_dest/node_modules"
              ''
            ) extraDeps
          );
          copyWasmCommands = lib.concatStringsSep "\n" (
            lib.mapAttrsToList (fileName: srcPath: ''
              mkdir -p "$dest/wasm"
              cp -L "${srcPath}" "$dest/wasm/${fileName}"
            '') wasmFiles
          );
          cleanedSrc = lib.cleanSourceWith {
            inherit src;
            filter =
              path: _:
              let
                rel = lib.removePrefix srcPrefix path;
              in
              !(builtins.any (p: rel == p || lib.hasPrefix "${p}/" rel) extraRm);
          };
        in
        assert allDepVersionChecks;
        stdenvNoCC.mkDerivation {
          pname = name;
          inherit (pluginPkg) version;
          src = cleanedSrc;

          dontConfigure = true;
          dontBuild = true;
          allowedReferences = [ ];

          installPhase = ''
            runHook preInstall
            dest="$out/share/pi-plugins/${name}"
            mkdir -p "$dest"
            cp -a . "$dest/"
            ${lib.optionalString usesKit ''
              mkdir -p "$dest/node_modules/@igouss"
              cp -rL "${pi-roam-kit}" "$dest/node_modules/@igouss/pi-roam-kit"
              chmod -R u+w "$dest/node_modules"
            ''}
            ${copyExtraDepsCommands}
            ${copyWasmCommands}
            runHook postInstall
          '';

          meta = {
            inherit description homepage platforms;
            license = lib.licenses.mit;
          };
        };
    in
    {
      lib = {
        inherit mkPiRoamKit mkPiRoamPlugin;
      };

      overlays.default = final: _prev: {
        pi-roam-kit = final.callPackage mkPiRoamKit { };
        mkPiRoamPlugin = final.callPackage mkPiRoamPlugin {
          inherit (final) pi-roam-kit;
        };
      };
    };
}
