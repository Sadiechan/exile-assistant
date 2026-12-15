# ExileAssistant

Overlay para Path of Exile 2 (1.0) que te guía por la campaña: detecta en qué zona estás y tu nivel leyendo el `Client.txt` del juego, y te dice qué hacer en cada zona, qué recompensas no puedes saltarte y si vas bajo o sobrado de nivel.

Solo lee el fichero de log. No lee la memoria del juego ni automatiza nada.

## Estado

- `crates/poe-log`: lector del log (zona, nivel de área, subidas de nivel). Probado con un `Client.txt` real de 111 MB: lo procesa entero en 0,16 s.
- `src-tauri`: app Tauri 2 con ventana transparente, siempre encima y que deja pasar los clics al juego.
- `src`: interfaz del overlay y lógica de la guía.
- `crates/pob`: lee códigos de Path of Building (PoE 2) y enlaces de pobb.in, maxroll, poe.ninja, pob.codes, poe2db y pastebin.
- `data/gems.json`: 1.243 gemas de PoB-PoE2 (tags, tier, armas). `data/planner/gem-unlocks.json`: a qué nivel se consigue cada tier.
- `data/campaign`: `areas.json` (72 áreas de los actos 1 a 4, extraídas de partidas reales) y la guía del Acto 1 (`act1.json`, borrador por verificar en 1.0).

## Uso

1. Pon el juego en **Ventana sin bordes** (Windowed Fullscreen). En pantalla completa exclusiva el overlay no se ve.
2. Abre ExileAssistant. Busca el `Client.txt` solo; si no lo encuentra, define la variable de entorno `EXILE_ASSISTANT_LOG` con la ruta.
3. `Ctrl+Alt+B` cambia entre la guía (Guide) y el planner (Build). En modo edición puedes pegar un código o enlace de PoB en Build.
4. `Ctrl+Alt+E` alterna entre **modo juego** (los clics pasan al juego) y **modo edición** (puedes arrastrar el overlay desde la cabecera).

El instalador de Windows se genera en cada push: pestaña *Actions* → última ejecución → artefacto `ExileAssistant-windows`.

## Desarrollo

```sh
npm install
npm test                  # lógica de la guía (vitest)
cargo test --workspace    # lector del log
npm run tauri dev         # overlay en local (Windows)
```

Reproducir un log real:

```sh
cargo run --release --example replay -- "C:\Program Files (x86)\Grinding Gear Games\Path of Exile 2 - poe2_production\logs\Client.txt"
```

Regenerar las gemas tras un parche (desde un clon de PathOfBuilding-PoE2):

```sh
python -I scripts/extract_gems.py <PathOfBuilding-PoE2>/src/Data/Gems.lua data/gems.json
```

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
