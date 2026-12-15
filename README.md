# ExileAssistant

Overlay para Path of Exile 2 (1.0) que te guía por la campaña: detecta en qué zona estás y tu nivel leyendo el `Client.txt` del juego, y te dice qué hacer en cada zona, qué recompensas no puedes saltarte y si vas bajo o sobrado de nivel.

Solo lee el fichero de log. No lee la memoria del juego ni automatiza nada.

## Estado

- `crates/poe-log`: lector del log (zona, nivel de área, subidas de nivel). Probado con un `Client.txt` real de 111 MB: lo procesa entero en 0,16 s.
- `src-tauri`: app Tauri 2 con ventana transparente, siempre encima y que deja pasar los clics al juego.
- `src`: interfaz del overlay y lógica de la guía.
- `crates/pob`: lee códigos de Path of Building (PoE 2) y enlaces de pobb.in, maxroll, poe.ninja, pob.codes, poe2db y pastebin.
- `src/engine.ts`: motor sin guía. Lee del build final el tipo de habilidad, el arma, los daños y los soportes de cada habilidad, y para cada nivel recomienda la mejor habilidad principal y sus soportes, con alternativas y el motivo. `data/skills.json` (de PoB-PoE2) dice qué soporte vale para qué habilidad.
- `data/gems.json`: 1.243 gemas de PoB-PoE2 (tags, tier, armas). `data/planner/gem-unlocks.json`: a qué nivel se consigue cada tier.
- `data/campaign`: `areas.json` (72 áreas de los actos 1 a 4, extraídas de partidas reales) y la guía del Acto 1 (`act1.json`, borrador por verificar en 1.0).

## Uso

1. Pon el juego en **Ventana sin bordes** (Windowed Fullscreen). En pantalla completa exclusiva el overlay no se ve.
2. Abre ExileAssistant. Busca el `Client.txt` solo; si no lo encuentra, define la variable de entorno `EXILE_ASSISTANT_LOG` con la ruta.
3. `Ctrl+Alt+E` alterna entre **modo juego** (los clics pasan al juego) y **modo edición** (puedes arrastrar el overlay desde la cabecera y cerrarlo con la ✕).
4. `Ctrl+Alt+O` muestra u oculta el overlay. El icono de la bandeja del sistema tiene las mismas opciones, *Check for updates* y *Quit*.
5. `Ctrl+Alt+B` cambia entre la guía (*Guide*), el planner (*Build*), el árbol (*Tree*) y el equipo (*Gear*). En modo edición puedes pegar en *Build* un código o enlace de Path of Building o el contenido de un `.build`, o elegir un archivo del Build Planner del juego (`Documents/My Games/Path of Exile 2/BuildPlanner`).
6. *Tree* muestra los siguientes puntos pasivos para tu nivel y un mini mapa ampliado donde toca poner el punto, con los siguientes puntos numerados igual que la lista (clic en el mapa para ver la build entera). Si el `.build` da niveles a los nodos, se respetan; si no, va primero por el camino más corto a los notables y keystones que más aportan. Mientras subes de nivel (hasta ~nivel 30) añade nodos de daño cercanos aunque no estén en tu árbol final (en morado, "leveling"), y te avisa de cuándo hacer refund: en cuanto tu camino final llega por sí solo a lo que tienes. El mini mapa dibuja los enlaces en curva como el juego, y los nodos intercambiables usan el nombre de tu clase.
7. *Build* también muestra checks de la etapa: nivel máximo de gema para tu skill principal, resistencias que necesitas tras la penalización de cada acto (−10% por acto desde el 2, −60% en endgame), qué skills de Spirit de tu build final puedes llevar con el Spirit de misiones, y un consejo de equipo.

8. *Gear*: haz Ctrl+C (o Ctrl+Alt+C) sobre un objeto en el juego y va a su slot; si ya había uno, lo reemplaza y te muestra qué ganas o pierdes (con *Undo* en modo edición). Con gear + árbol + misiones calcula vida, resistencias reales tras la penalización del acto, atributos, Spirit y DPS del arma, y recomienda qué mejorar y qué stats buscar para tu skill principal. Cada objeto tiene una nota (0-100) según sus stats para tu skill y el tier de cada mod para su item level.

### En qué se basan las recomendaciones (sin guía)

- **Skill principal:** la del build final que ya puedes conseguir; si no, la que comparte tipo de daño, forma de golpear, arma y atributo con tu build. Las que necesitan otra skill para prepararlas bajan.
- **Supports:** primero los de la misma familia que tu setup final (Rapid Attacks I antes de tener II). Suman más daño, velocidad de ataque o lanzamiento, y golpear a más enemigos. Se descartan los que ponen cooldown, los de daño que la skill no hace y los de daño en el tiempo para skills de golpe.
- **Datos:** PoB-PoE2 (datos 1.0): gemas, skills, árbol, recompensas de misiones y penalización de resistencias.

## Actualizaciones

La app busca una versión nueva al arrancar y desde *Check for updates* en la bandeja; si la hay, la descarga, la instala y se reinicia. Para publicar una versión: sube `version` en `src-tauri/tauri.conf.json` y `package.json`, haz commit y empuja una etiqueta `vX.Y.Z`. El workflow *Release* firma el instalador con el secreto `TAURI_SIGNING_PRIVATE_KEY` y publica `latest.json` en GitHub Releases.

El instalador de Windows se genera en cada push: pestaña *Actions* → última ejecución → artefacto `ExileAssistant-windows`.

## Desarrollo

```sh
npm install
npm test                  # lógica de la guía (vitest)
cargo test --workspace    # lector del log
npm run tauri dev         # overlay en local (Windows)
```

Path of Building dentro de la app (números reales en la pestaña Gear): el
overlay se arranca otra vez con `--pob-worker`, que corre PoB headless con
LuaJIT (mlua) y el puente `src-tauri/pob-host/host.lua`. PoB no está en git;
se descarga en el commit de `scripts/pob/POB_COMMIT` y se prepara en
`src-tauri/pob` (CI lo hace antes de compilar):

```sh
bash scripts/pob/fetch.sh
EXILE_POB_DIR=$PWD/src-tauri/pob cargo test pob   # arranca PoB y compara un objeto
```

Para subir de versión de PoB, cambia el commit en `POB_COMMIT`.

Reproducir un log real:

```sh
cargo run --release --example replay -- "C:\Program Files (x86)\Grinding Gear Games\Path of Exile 2 - poe2_production\logs\Client.txt"
```

Regenerar las gemas tras un parche (desde un clon de PathOfBuilding-PoE2):

```sh
python -I scripts/extract_gems.py <PathOfBuilding-PoE2>/src/Data/Gems.lua data/gems.json
python -I scripts/extract_skills.py <PathOfBuilding-PoE2>/src/Data/Skills data/gems.json data/skills.json
python -I scripts/extract_tree.py <PathOfBuilding-PoE2>/src/TreeData/1_0/tree.lua data/tree.json
python -I scripts/extract_mods.py <PathOfBuilding-PoE2>/src/Data/ModItem.lua data/mods.json
python -I scripts/extract_power.py <PathOfBuilding-PoE2>/src/Data/Skills data/gems.json data/skill-power.json
```

Simular el leveling en Path of Building (Linux, unos 35 minutos con 3 procesos). Para cada nivel de la campaña, arma y skill, PoB calcula el DPS con el nivel de gema que tendrías y elige los supports que más daño dan, uno para limpiar y otro para bosses. Escribe `data/planner/leveling-sim.json`:

```sh
sudo apt-get install luajit luarocks && sudo luarocks install luautf8
cp -r <PathOfBuilding-PoE2> /tmp/pob && python -I scripts/sim/patch_pob.py /tmp/pob
scripts/sim/run.sh /tmp/pob 3
```

`patch_pob.py` reescribe las pocas líneas que usan la sintaxis extendida del LuaJIT de PoB (`+=`, `?.`, `continue`) para que corra en un LuaJIT normal. Las guías de leveling 1.0 y las opiniones de jugadores sobre cómo se siente cada skill están en `data/planner/leveling-meta.json`, con sus fuentes.

Ver como JSON lo que lee el planner de un código PoB:

```sh
cargo run -p pob --example dump -- crates/pob/tests/fixtures/teyo_build.txt
```

Regenerar la tabla de áreas desde tu log:

```sh
python -I scripts/extract_areas.py <Client.txt> data/campaign/areas.json
```

## Formato del log (1.0)

| Señal | Línea |
| --- | --- |
| Zona | `Generating level 3 area "G1_3" with seed ...` |
| Nombre de zona | `[SCENE] Set Source [Mud Burrow]` (ignorar `(null)` y `(unknown)`) |
| Nivel | `: Nombre (Clase) is now level 12` |

`You have entered ...` no aparece en los logs de PoE 2.
