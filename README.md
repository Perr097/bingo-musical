# Bingo Musical

Bingo con cartones impresos, canciones de 1990 a 2026 y una pantalla para TV. Esta versión vive en la copia local del proyecto de [MatiasCiccone](https://github.com/MatiasCiccone/bingo-musical-cumple). Los archivos históricos de las rondas anteriores se conservan en `rondas/`.

## Abrir en Windows

1. Hacé doble clic en **iniciar-bingo.cmd** y dejá abierta la ventana que sirve el juego. Si querés iniciarlo desde PowerShell, ejecutá `python -m http.server 8000 --bind 127.0.0.1` desde la carpeta del proyecto.
2. Entrá a [Bingo Musical](http://localhost:8000/) en Chrome o Edge. En este equipo, los cinco videos del piloto funcionaron con `localhost`; con `127.0.0.1` YouTube devolvió una restricción de integración.
3. Entrá en **Ajustes** y elegí la cantidad de partidas y cartones. Se parte de ese catálogo o de las canciones con enlace, según la casilla que elijas.
4. Andá a **Cartones PDF**. El diseño inicial usa la paleta Morado noche y la foto del cumple al costado. Podés cambiar la paleta, quitar la foto o reemplazarla desde la vista previa. Elegí el intervalo y tocá **Exportar PDF / imprimir**. En el diálogo seleccioná **Guardar como PDF**, papel A4 y escala 100 %. Activá los gráficos de fondo y desactivá los encabezados y pies del navegador.
5. Abrí **Pantalla TV** en otra ventana del mismo navegador y movela al monitor o televisor con escritorio extendido. Activá pantalla completa desde esa ventana. El panel del animador sigue en la computadora y controla el sonido. La TV muestra el título cuando el animador lo revela.
6. Ensayá con **Ajustes → Ensayar con el lote real**. Usá **Simular reproducción** si querés comprobar los premios sin esperar los videos. El progreso del ensayo se guarda aparte.
7. Descargá un respaldo JSON desde **Ajustes** después de imprimir y durante la partida si querés tener una copia portátil. El navegador guarda el estado al cambiarlo y recupera una copia anterior si el guardado principal se daña. La recuperación entre equipos se hace con el respaldo JSON.

## Animar la partida

- Repartí un cartón por persona y verificá el código impreso. Cada partida tiene sus propios números.
- Tocá **Siguiente canción** y el fragmento intenta reproducirse automáticamente cuando YouTube termina de cargarlo. Si Chrome bloquea el primer inicio con sonido, tocá **Activar audio automático** una sola vez. La canción entra al historial cuando empieza a reproducirse. Podés pausarla, repetir el fragmento, adelantar cinco segundos y volver a preparar cualquier canción del historial. La duración inicial es de 45 segundos y se puede configurar en Ajustes o por canción. El segundo inicial se edita en la biblioteca.
- Si YouTube rechaza un video, probá otro enlace en la biblioteca. También podés abrir el enlace en YouTube y confirmar que el público lo escuchó antes de anotarlo, o bien omitirlo y reincorporarlo más adelante.
- Se premian, en este orden, primera línea, segunda línea de otra persona y bingo completo. Valen las filas, las columnas y ambas diagonales principales. El panel muestra los cartones que llegaron primero al premio y señala si lo lograron en el mismo turno. Ante un empate, confirmá uno de esos cartones. Un empatado puede seguir siendo elegible para la segunda línea.
- Ingresá el número impreso y el nombre de la persona. Por defecto una misma persona y un mismo cartón quedan excluidos de los tres premios. Si desactivás esa opción al generar el lote, quien ganó una línea también puede ganar el bingo. Confirmar un ganador abre la ruleta de premios numerados.

## YouTube

El reproductor oficial reproduce los enlaces guardados sin clave de búsqueda. Los 124 enlaces del catálogo provienen de publicaciones identificadas en YouTube. Se comprobó el inicio de cada video con el reproductor integrado en `localhost`. La sección **Biblioteca** permite probar cada video, cambiar la URL, controlar los fragmentos y desactivar canciones antes de generar cartones.

Habilitá la búsqueda por título y artista con estos pasos.

1. En [Google Cloud Console](https://console.cloud.google.com/apis/library/youtube.googleapis.com), creá o seleccioná un proyecto y habilitá **YouTube Data API v3**.
2. En Credenciales, creá una **clave de API**. Restringí su uso a **YouTube Data API v3** y al sitio web que vayas a usar. En local agregá `http://localhost:8000/*`. Para GitHub Pages, agregá `https://TU-USUARIO.github.io/*` o tu dominio, según corresponda.
3. Pegá la clave en **Ajustes → YouTube**. Probá **Biblioteca → Buscar** en una canción. Podés elegir un resultado o buscar en lote los enlaces faltantes. El lote guarda las coincidencias que reconoció por título y canal.
4. Los enlaces guardados mediante la API se vuelven a buscar cuando vencen a los 29 días. Los enlaces incluidos o pegados manualmente quedan en la biblioteca. La clave queda en la sesión de esa pestaña y los respaldos no la incluyen.

La cuota estándar documentada es de 100 búsquedas diarias por proyecto. YouTube Premium depende de que el navegador reconozca la cuenta que tiene la membresía y permita las cookies de YouTube para el reproductor integrado. El juego no requiere otra suscripción. [Cuota oficial](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits) · [Ayuda de YouTube Premium](https://support.google.com/youtube/answer/7437519?hl=es-ag).

El [piloto local](http://localhost:8000/piloto.html) trae cinco canciones y un video de control de Google. [Documentación del reproductor](https://developers.google.com/youtube/iframe_api_reference).

## GitHub Pages

La aplicación se sirve tal como está. En un repositorio independiente, subí los HTML, los módulos `.mjs`, los CSS, `.nojekyll` y `assets/`. Activá **Settings → Pages → Deploy from a branch**, elegí tu rama y la carpeta `/ (root)`. Las rutas relativas funcionan bajo la ruta del repositorio. El avance local y el de GitHub Pages pertenecen a orígenes distintos. Para trasladar una partida, descargá el JSON y restauralo en el otro origen. [Documentación de GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Diagnóstico del proyecto de origen

| Área | Proyecto de origen | Implementación |
| --- | --- | --- |
| Arquitectura | Un HTML con estilos, biblioteca, lógica y OAuth, más los archivos históricos | Aplicación estática en módulos. Sin backend ni dependencia de compilación |
| Cartones | Selección con semilla, sin restricciones por artistas o combinaciones | Lotes persistentes, combinaciones únicas, verificación de todos los colaboradores y balance por género y década |
| Premios | Confirmación del animador y ruleta numerada. Quien tenía línea también podía tener bingo | Tres premios en orden, empate por turno, ganador identificado y ruleta original |
| Reproducción | Integración con Spotify y control sujeto a su cuenta | IFrame Player API para reproducción y Data API v3 para búsqueda |
| Continuidad | Estado local ligado a la huella de la configuración | Autoguardado, respaldo anterior, restauración JSON y ensayo separado |

Se conserva el sorteo, la validación por número, la ruleta con sonido y gestos, la estimación de duración, la pantalla completa, la impresión A4, la opción de bolsas separadas, el historial y la posibilidad de deshacer. Los cartones de las rondas históricas requieren la versión original que los generó. Los cartones nuevos se identifican por el código del lote. Cada tema tiene un género principal a efectos del balance. Si faltan artistas de una época o género, la generación ajusta sus objetivos a la biblioteca disponible o explica por qué el lote solicitado no se puede generar.

La lista original atribuía «Sólo Se Vive Una Vez» a Erreway. Como no se pudo corroborar esa versión, el catálogo usa «Bonita de Más», del mismo grupo. Se completaron los créditos de colaboraciones que figuraban abreviadas y se agregaron cuatro canciones de 2025 y 2026. [«Bonita de Más» en YouTube](https://www.youtube.com/watch?v=dMELnwDaejA).

## Pruebas reproducibles

Con Node.js 22 o posterior, ejecutá `node --test pruebas/bingo.test.mjs`. Los casos abarcan 1.500 cartones en un lote, bolsas separadas, todas las líneas, empates, 40 partidas completas, operaciones de guardado y recuperación, formato de impresión, controles de fragmentos y respuestas simuladas de YouTube Data API v3. La prueba de búsqueda con una clave real se hace desde Ajustes y Biblioteca.

En el navegador se completó un ensayo con tres ganadores y se comprobó la recuperación al recargar y al importar un respaldo JSON. Con «De Música Ligera» se observó el inicio en 0:36, el adelanto a 0:41, la vuelta a 0:36 al repetir y el corte en 0:58. La [muestra de cartones](output/pdf/bingo-musical-muestra.pdf) usa la paleta Morado noche y la foto del cumple en dos hojas A4. También se cargó la aplicación desde un subdirectorio local para comprobar las rutas relativas.
