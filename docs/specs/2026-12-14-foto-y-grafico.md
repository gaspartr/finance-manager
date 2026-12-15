# Gráfico de cartera y foto diaria · prompt en 3 fases

Repo: gaspartr/finance-manager. Este prompt tiene tres briefs. **Hacé solo la Fase 1.** Al terminarla, devolvé su reporte de cierre y frená. Las fases 2 y 3 arrancan cuando te dé el OK.

Orden: la Fase 1 va primero porque cada noche que la foto no guarda el detalle por activo es historia que no se puede reconstruir. La Fase 2 usa esos datos para filtrar el gráfico. La Fase 3 cambia una convención de carga y no tiene apuro.

Guardá este prompt como `docs/specs/2026-12-14-foto-y-grafico.md` en la rama de la Fase 1. No tiene montos reales.

## Reglas para las tres fases
- Leé `CLAUDE.md`, `docs/sheet-schema.md`, `docs/design-notes.md` y `docs/fixing-the-history.md` antes de proponer nada.
- El repo y los logs de Actions son públicos. Nunca montos reales ni nombres de activos en el código, los tests, los commits o los logs. Los tests usan números y tickers inventados (AAA, BBB…). Si una captura muestra datos reales, queda fuera del repo.
- Riesgo medio: plan mode. Proponé el plan y esperá mi OK. Trabajá en la rama `brief/<slug>` y no hagas push a main sin mi OK.
- Commits: mencionan el ID del brief. Autor: gaspo <74313601+gaspartr@users.noreply.github.com>. Terminan solo con `Co-Authored-By: Claude …`, sin la línea `Claude-Session`.
- gestor (la planilla) está todo en inglés, con configuración regional en_GB. Los encabezados y textos nuevos de la planilla van en inglés.
- Yo edito gestor a mano. Leé la estructura real antes de escribir y ubicá los bloques por nombre de encabezado, no por dirección fija. Un cambio estructural en gestor (pestaña nueva, columnas nuevas, mover un bloque) va en el plan y se hace con mi OK.
- Si encontrás algo roto fuera del alcance, anotalo en el reporte y no lo arregles.
- Antes de cada commit: `npm run check`, `npm test` y `cd analytics && pytest`, todo en verde.
- Skills: superpowers (plan y TDD), Context7 (gspread, d3, cualquier API externa) y Playwright MCP (capturas con datos inventados). En la Fase 2 también impeccable. Si alguna no está instalada, avisame en vez de seguir sin ella.

---

## Fase 1 · [ID: 2026-12-14-foto-por-activo] Foto con detalle por activo, tipo de cambio del día y activos sin precio
Tipo: feature · Riesgo: medio

### Contexto
La foto (`analytics/finance/snapshot.py`, `python -m finance snapshot`) corre 4 veces por día: un reloj de Apps Script dispara `snapshot.yml`. Hoy guarda solo totales en `📸 portfolio history` B:F: date | value (USD) | net invested (USD) | value (ARS) | exchange rate (ARS per USD), que es el BNA de dashboard I8. Sin el valor por activo no se puede filtrar el gráfico por tipo ni saber qué movió la cartera, y ese dato no se recupera después.
Lo que dice el changelog: el 12/12 (B2) se sacaron del historial los números imposibles (`check`, `ImpossibleValue`). La foto pisa la fila del día y ya no existe el job `check`, así que cada horario corre dos veces: lo nuevo tiene que seguir siendo idempotente.

### Objetivo
Que cada foto guarde, además de los totales, el valor de cada activo, los tipos de cambio del día y qué activos quedaron sin precio. Y que un activo nuevo entre solo, sin tocar código.

### Alcance
Incluye:
1. **Detalle por activo.** En cada foto, una fila por cada activo con cantidad neta ≠ 0: `date | asset | class | quantity | price (USD) | value (USD) | net invested (USD) | status`. Mi propuesta es una pestaña nueva, `📸 asset history`, en formato largo (una fila por activo por día): así un activo nuevo es una fila más y no una columna nueva. Si ves algo mejor, proponelo en el plan con sus trade-offs. Guardá el detalle al nivel más fino, el activo: las clases salen de sumar.
2. **Activos nuevos, solos.** Leé el bloque de activos de `💼 investments` (hoy B15:J27) por encabezado y hasta la última fila con datos, aunque yo le agregue filas. Entra cualquier activo con cantidad neta ≠ 0. La clase sale de la planilla, no del código: ni listas de tickers ni mapeos en Python.
3. **Tipo de cambio del día.** Sumá a `📸 portfolio history` columnas para el MEP, el CCL y el dólar cripto (venta), tomados de dolarapi.com (`/v1/dolares`, casas `bolsa`, `contadoconliqui` y `cripto`; es pública y no pide clave). Antes de usarla, revisá con Context7 o con su documentación que siga así. La columna F (BNA) no cambia.
4. **Activos sin precio.** Un activo con cantidad ≠ 0 y precio no numérico (#N/A, vacío o texto) queda con status `no price`. En `📸 portfolio history`, una columna `unpriced assets` guarda los tickers sin precio de esa foto. El log dice solo "N assets without price", sin nombres ni montos. **La foto se guarda igual**, porque hay activos que nunca tienen precio automático. Hoy, si los precios todavía dicen #N/A, la foto reintenta. Ese reintento tiene que seguir andando: distinguí "los precios todavía cargan" de "este activo no tiene precio".
5. Actualizá `docs/sheet-schema.md`, `docs/design-notes.md` (por qué este formato), `docs/fixing-the-history.md` (cómo arreglar una noche en la pestaña nueva) y `CLAUDE.md` si cambia algo de arquitectura.

No incluye / no tocar:
- La app (`index.html`, `entry.js`).
- Los analytics (`performance.py`, `rebalance.py`, `🧮 portfolio analytics`): siguen leyendo solo los totales.
- Cómo se calculan value (ARS) y el BNA.
- Rellenar el detalle de noches anteriores: solo proponé en el reporte cómo se haría y cuánto costaría. No lo hagas.

### Comportamiento esperado (datos inventados)
- Dada una cartera con AAA (clase Crypto, 2 u. a US$ 50) y BBB (clase S&P 500, 10 u. a US$ 20), cuando corre la foto: `📸 portfolio history` tiene la fila del día con value 300, igual que hoy, y `📸 asset history` suma 2 filas que dan 300 entre las dos.
- Si corre dos veces el mismo día, ninguna pestaña queda con filas duplicadas: la segunda corrida reemplaza el bloque del día. Si entre las dos corridas se vendió todo BBB, el bloque del día queda con 1 fila, sin restos de la corrida anterior.
- Si agrego en la planilla un activo CCC con su clase y lo compro, la foto siguiente lo incluye sin cambiar código.
- Un activo vendido del todo (cantidad neta 0) no aparece.
- Caso borde: DDD con 5 u. y precio #N/A → su fila tiene status `no price` y value vacío, `unpriced assets` dice DDD, la foto se guarda y el log dice "1 asset without price".
- Caso borde: dolarapi.com responde 500 o no responde a tiempo → la foto se guarda con MEP, CCL y cripto vacías, y la corrida termina en verde con un aviso.
- Caso borde: la suma de los activos difiere en más de 1 centavo de value (USD) de los totales → aviso en el log, la foto se guarda igual y en el reporte explicás de dónde sale la diferencia (USD cash, FIMA u otra cosa).

### Restricciones
- No tocar la idempotencia ni el grupo de concurrency "snapshot". `check` e `ImpossibleValue` siguen validando el total.
- `sheets.py` sigue siendo el único módulo que habla con Google.
- Volvé a aplicar los formatos de número de la pestaña nueva en cada corrida, como se hace con `ANALYTICS_FORMATS`: escribir puede pisarlos.
- Un tope de filas como `HISTORY_LAST_ROW`, con un error claro cuando se llena.
- Si sumás una dependencia, va con hash en `requirements*.txt`, igual que el resto (B1).

### Pistas (no órdenes)
`config.py` (`TOTALS_RANGE`, `CLASSES_RANGE`, `HISTORY_RANGE`), `snapshot.py` (`build_snapshot`, `target_row`, `take_snapshot`), `sheets.py`, `__main__.py` (`snapshot_when_ready` y los reintentos). Bloque de clases: `💼 investments` B5:H12 (Python lee B6:D12; la fila 12, FIMA, queda fuera de los totales). Activos: B15:J27, validación B16:B26. Trades: B31:L, datos desde la fila 32.

### Preguntas abiertas
- ¿El bloque de activos tiene una columna de clase? Si no la tiene, proponé el cambio en la planilla y esperá mi OK.
- ¿De dónde sale el invertido neto por activo: de una columna del bloque de activos o sumando los trades? Hoy el Python no lee los trades: si hace falta, justificalo.
- ¿Cómo entra un bono o una acción argentina? Verificá si GOOGLEFINANCE los cotiza. Si no, proponé un precio manual en la planilla, con su fecha, y un status `manual price` distinto de `no price`.
- USD cash: ¿es un activo del bloque o solo una clase? El detalle tiene que cerrar con el total.
- La pestaña nueva, ¿la crea el código si no existe o la creo yo? Prefiero que la cree el código, con encabezados y de forma idempotente.

### Verificación
- `cd analytics && pytest` en verde, con un test por cada caso de arriba (gateway falso, TDD). `npm run check` y `npm test` siguen en verde.
- Después de mergear con mi OK, corro yo "Portfolio snapshot" a mano (Run workflow) y reviso la planilla.
- Cómo lo pruebo a mano: abro `📸 asset history`, sumo el value del bloque del día y lo comparo con `📸 portfolio history`. Después corro el workflow otra vez y verifico que no aparezcan filas duplicadas.

---

## Fase 2 · [ID: 2026-12-14-grafico-cartera] Rangos, filtro por tipo y marcas en el gráfico de cartera
Tipo: feature · Riesgo: medio · Empieza cuando la Fase 1 esté en main.

### Contexto
El gráfico de cartera sale del calc compartido `crecimiento` (index.html). Volt lo dibuja con d3 en `crecimiento-chart` y Dusk con SVG a mano en `dk-area`. Muestra el valor de cada foto más un punto en vivo de hoy, y una línea escalonada con lo invertido según los trades. No tiene rangos, no distingue las noches sin foto ni marca aportes y retiros. Python ya calcula el TWR y el resultado de mercado en `performance.py` (`with_returns`, `time_weighted_return`). Los números de la app tienen que coincidir con los de Python.

### Objetivo
Ver cuánto ganó o perdió la cartera por mercado, sin contar aportes, en el período y el tipo de activo que elija. Y saber qué noches faltan y cuándo puse o saqué plata.

### Alcance
Incluye, en Volt y en Dusk:
1. **Rangos 1D · 1M · 1A · Todo.** Arranca en Todo o en el último rango elegido, guardado en localStorage `gg-rango` (siempre dentro de try/catch). Arriba del gráfico va el resultado de mercado del período, en US$ y en %:
   - US$ = (valor final − valor inicial) − (invertido final − invertido inicial).
   - % = TWR del período, encadenando las noches con la misma fórmula que `performance.py`.
   - 1D = valor en vivo de hoy contra la última foto anterior a hoy.
   - Si el rango arranca antes de la primera foto, empieza en la primera y lo aclara ("desde 20/11").
2. **Filtro por tipo:** Todo más cada clase que aparezca en `📸 asset history`. Con una clase elegida, la curva es el value de esa clase, lo invertido es el net invested de la clase y el resultado se calcula igual. Antes del primer día con detalle por activo la clase no tiene datos: el gráfico lo dice y no inventa nada.
3. **Noches sin foto:** un día sin fila entre la primera y la última foto se dibuja distinto (punteado o hueco), con una marca discreta, y su tooltip dice "Sin foto". No se interpola como si fuera un dato. Hoy, que todavía no tiene foto, no cuenta como noche faltante.
4. **Aportes y retiros:** cada día en que cambia el invertido neto respecto de la foto anterior lleva una marca sobre la curva. Aporte y retiro se distinguen por la forma, no solo por el color, y el tooltip muestra fecha y monto. Con una clase elegida, se marcan los movimientos de esa clase.
5. **Sin precio:** si la última foto tiene `unpriced assets`, la tarjeta del gráfico avisa (por ejemplo: "AAA sin precio en la foto del 14/12: el valor está subestimado"), y las noches con activos sin precio llevan una marca en la curva.

No incluye / no tocar: el Python, la planilla (más allá de leer la pestaña nueva), la dona, "qué comprar este mes", el formulario y los colores y tipografías de los looks, salvo lo que necesiten las marcas nuevas.

### Comportamiento esperado (datos inventados)
- Fotos: 01/12 value 100 e invertido 100; 10/12 value 150 e invertido 140 (aporte de 40 el 05/12); 14/12 value 160 e invertido 140. En Todo, el resultado es US$ +20 (60 de diferencia en el valor menos 40 de aporte), y el 05/12 lleva una marca de aporte de US$ 40.
- 1D, el 14/12: valor en vivo 165, foto del 13/12 en 160 y ningún trade hoy → +US$ 5 / +3,1 %.
- 1M, el 14/12, si la primera foto es del 20/11: el período arranca el 20/11 y lo dice.
- Hay fotos el 08/12 y el 11/12 y ninguna el 09 y el 10 → 2 noches marcadas y el tooltip del 09/12 dice "Sin foto".
- El invertido baja de 140 a 90 el 12/12 → marca de retiro de US$ 50.
- Caso borde: con una sola foto, el % muestra "—" (nunca NaN).
- Caso borde: si la clase elegida todavía no tiene detalle, aparece el estado vacío del look y no hay errores en la consola.
- Con el mismo set de datos, el TWR de Todo en JS coincide con el de `performance.py` (±0,01 pp).

### Restricciones
- La lógica va una sola vez, en el calc compartido (`crecimiento` o uno nuevo), como funciones puras con tests. Volt y Dusk solo dibujan.
- En celular (≤700 px), los botones de rango y el selector entran sin scroll horizontal y no los tapan la barra de abajo ni el "+". Objetivos táctiles de 44 px.
- Accesibilidad: `aria-pressed` en los botones de rango, `label` en el selector, un `aria-label` del gráfico que diga el rango y el tipo, y una leyenda en texto para las marcas.
- Todos los textos nuevos en EN y ES, con el mecanismo que ya existe (`t-en`/`t-es`, `gg.t`).
- `sw.js` sigue siendo network-first y no cachea datos. Nada por CDN: d3 es el local.

### Skills
- superpowers: plan, y TDD para las funciones de rango, resultado, huecos y flujos.
- impeccable: `/audit` de la tarjeta del gráfico en Volt y Dusk antes de tocar estilos, y `/polish` al final.
- Playwright MCP: 8 capturas con la API falsa (Volt y Dusk × celular de 390 px y compu de 1280 px × "Todo" y "1M con una clase").

### Pistas (no órdenes)
En index.html: el calc `crecimiento`, `crecimiento-chart`, `dk-area`, `gg.diaCartera` (tooltip), `C.rangos` (ahí se suma la pestaña nueva) y el CSS `dk-rango` / `dk-eje`. La fórmula está en `analytics/finance/performance.py`. Los tests jsdom ya existen.

### Preguntas abiertas
- ¿Conviene un fixture JSON compartido entre pytest y jsdom, para que Python y JS calculen siempre el mismo TWR? Proponelo.
- Dusk usa una escala que no arranca en 0 y muestra las cifras en texto (mín./máx.). Proponé con una captura dónde va el resultado del período.
- 1A con menos de un año de datos: prefiero que quede habilitado y diga "desde dd/mm".

### Verificación
- `npm run check` y `npm test` con los tests nuevos. `pytest` si tocás el fixture.
- Cómo lo pruebo a mano: en el iPhone, cambio rangos y clases, y comparo el resultado de Todo con el "market result" de `🧮 portfolio analytics`.

---

## Fase 3 · [ID: 2026-12-14-tc-operaciones] Tipo de cambio de los trades según una regla
Tipo: feature · Riesgo: medio · Empieza con mi OK; puede esperar a enero.

### Contexto
Hoy, cuando cargo un trade en USD sin tipo de cambio, el formulario (`entry.js`) congela en investments L el de Google Finance (dashboard I24) del momento de cargar, aunque la operación sea de otro día. El changelog del 07/12 ya lo anota como punto frágil. Con la Fase 1, `📸 portfolio history` guarda el MEP, el CCL y el dólar cripto de cada día.

### Objetivo
Que el tipo de cambio de un trade siga esta regla:
1. El que tipeo (sale de la captura de IOL) gana siempre.
2. Si no tipeé nada y la operación fue en Binance, el dólar cripto del día de la operación.
3. Si no, el MEP del día de la operación.
Si ese día no tiene foto, se usa la anterior más cercana. Si no hay ninguna, Google Finance (I24) como hasta ahora, con un aviso.

### Alcance
- Incluye: el wizard de Investment en la ruta "Pagado en USD". En el paso del tipo de cambio se muestra el valor sugerido y de dónde sale ("MEP del 10/12: 1.480") antes de confirmar. Actualizar `docs/sheet-schema.md` y `CLAUDE.md` con la convención nueva.
- No incluye: trades pagados en pesos (CCL > 1), filas en USD de transactions (K), el Python ni la skill de carga, que vive fuera del repo.

### Comportamiento esperado (datos inventados)
- Trade de AAA (cripto, Binance) del 10/12 sin TC y con el dólar cripto del 10/12 en 1.500 → L = 1.500.
- Trade de BBB del 10/12 sin TC y con el MEP del 10/12 en 1.480 → L = 1.480.
- Si tipeo 1.490 → L = 1.490.
- Caso borde: carga atrasada del 01/12 sin TC y sin foto ese día → se usa la del 30/11. Si no hay ninguna foto anterior → I24, con un aviso.

### Preguntas abiertas
- ¿Cómo sabe el formulario que la operación fue en Binance? Opciones: deducirlo de la clase (Crypto → Binance), sin tocar la planilla, o sumar un campo "broker" (IOL | Binance), que necesita una columna nueva en trades. Proponé y esperá mi OK.

### Verificación
`npm run check` y `npm test` con tests del wizard (API falsa) para cada caso. A mano: cargo un trade de prueba con fecha anterior, lo verifico en la planilla y lo borro desde la edición.

---

## Reporte de cierre (uno por fase)
- Qué cambió (archivos y resumen) y en qué commits.
- Decisiones que tomaste y por qué (formato de la pestaña nueva, de dónde sale la clase, cómo distinguís "precios cargando" de "sin precio", dónde quedó cada control del gráfico).
- Tests y chequeos corridos, con resultado.
- Cambios que necesitás que haga yo en la planilla.
- Lo que no pudiste hacer o quedó dudoso.
- Problemas encontrados fuera del alcance.
- Puntos frágiles: dónde podría fallar esto más adelante (por ejemplo, si renombro un encabezado o muevo el bloque de activos).
