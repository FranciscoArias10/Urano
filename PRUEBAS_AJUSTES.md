# Revisión de Ajustes de Urano: lo probado y lo pendiente

Última actualización: 25-12-2026.

Revisamos los Ajustes de Urano pestaña por pestaña: probamos cada opción, arreglamos los fallos y subimos cada arreglo a `master`. Cada fallo arreglado lleva su commit.

Para cada punto se indica cómo se comprobó:

- **App**: probado en la aplicación de escritorio (`npm run tauri dev`).
- **Navegador**: probado en el navegador de pruebas (http://localhost:1420, con datos simulados).
- **Tests**: probado con tests automáticos (vitest).
- **Código**: solo revisado leyendo el código, sin ejecutarlo.

---

## 1. Probado

### Apariencia

Fallos encontrados y arreglados:

- **Temas de la comunidad** (6be3976): no se aplicaban nunca.
- **Fragmentos CSS** (6be3976): al desactivar uno, seguía aplicado en la ventana principal.
- **Fuente del texto** (6be3976): el editor y el título de la nota usaban la fuente de la interfaz. El código en línea ahora usa la fuente monoespaciada.
- **Tamaño de la fuente** (6be3976): el título de la nota no cambiaba de tamaño, y Ctrl + rueda del ratón no funcionaba.
- **Color de acento** (6be3976): el cursor, la selección, el lienzo, el gráfico y varios modales usaban un naranja fijo en vez del color de acento.
- **Ventana translúcida** (87b82c1): no hacía nada. Ahora aplica el efecto Acrylic nativo de Windows.
- **Colores de fondo** (3180304): no coincidían con los de Obsidian, ni en la barra de pestañas ni en la cinta lateral.
- **Título de la ventana de Ajustes** (6be3976): seguía apareciendo como "Settings" aunque el idioma fuera español.

Comprobado en: App.

### Interfaz

Fallos encontrados y arreglados:

- **Zoom con el teclado** (5e76bb5): Ctrl+= y Ctrl+- iban del 50 % al 200 %, pero el control deslizante solo admite del 70 % al 150 %. Al reiniciar se perdía el zoom.
- **Menús nativos** (99b7742): solo afectaba al menú del editor. Ahora todos los menús usan los del sistema operativo.
- **Estilo del marco de la ventana** (d04f4f6): la descripción avisaba de un reinicio que no hace falta.

Comprobado en: App.

### Editor

Fallos encontrados y arreglados en el commit 3758560:

- **Listas inteligentes**: Tab en cualquier punto de un elemento de lista ahora sangra el elemento entero.
- **Listas inteligentes desactivadas**: Enter ya no continúa la lista.
- **Emparejar corchetes y emparejar sintaxis Markdown**: ahora son opciones independientes. La de Markdown envuelve la selección al escribir `*`, `_`, `~`, `=` o `` ` ``.
- **Propiedades en el documento: Ocultas**: ahora pliega las propiedades en la vista previa en vivo.

Fallos encontrados y arreglados en el commit 602140d:

- **Propiedades en el documento: Visibles**: se muestran como un bloque de propiedades. Las opciones "Código fuente" y "Ocultas" también se probaron.
- **Números de línea y flechas de plegado**: ya no se desalinean. Se desalineaban por las líneas horizontales y las citas.

Fallos encontrados y arreglados en el commit 182b525:

- **Plegar encabezados y plegar por sangría**: ahora son opciones independientes.
- **Vista por defecto de pestañas nuevas y modo de edición por defecto**: ahora se aplican a cada pestaña nueva, no solo al arrancar.
- **Modo Vim**: Enter, Tab y Retroceso en modo normal ya no modifican el texto.
- **Emparejar corchetes**: Retroceso dentro de un par vacío borra los dos caracteres.
- **Derecha a izquierda**: las listas anidadas en la vista de lectura se sangran desde la derecha.

Fallo encontrado y arreglado en el commit 4dc5578:

- **Conversión automática de HTML**: el HTML pegado que contenía imágenes llegaba como texto plano. Ahora se convierte a Markdown.
  - Comprobado en la app: Ctrl+V convierte el HTML con y sin imágenes, y Ctrl+Shift+V pega texto plano.

Comprobado en: App.

### Archivos y enlaces

Fallos encontrados y arreglados:

- **Carpetas de notas nuevas, de adjuntos y de lienzos** (d7f561e): una ruta como `../fuera` creaba archivos fuera de la bóveda. Comprobado en: App.
- **Borrar adjuntos al borrar una nota** (6139341): podía borrar el adjunto equivocado (por ejemplo, `banana.png` en lugar de `a.png`). Comprobado en: App.
- **Actualizar enlaces internos desactivado** (172b4b6): al mover archivos o renombrar carpetas no preguntaba si actualizar los enlaces. Comprobado en: App.
- **Archivos excluidos** (7316b5b): las reglas coincidían con carpetas situadas por encima de la bóveda.
  - Comprobado en la app: lo excluido desaparece del selector rápido, la búsqueda, las etiquetas, los enlaces entrantes, las sugerencias de enlaces y la vista gráfica. Sigue en el árbol de archivos.
- **Confirmación al borrar** (3758560): el mensaje no decía si el archivo iba a la papelera.

Probado sin encontrar fallos:

- **Nuevo formato de enlace** (más corto, relativo y absoluto, con wikilinks y con enlaces Markdown). Comprobado con un test temporal.

### Atajos de teclado

Fallos encontrados y arreglados:

- **Botón "+"** (3758560): reemplazaba el atajo por defecto en lugar de añadir otro.
- **Atajos que usa el editor** (9f5e3eb): CodeMirror atendía antes algunas teclas que Urano usa. Por ejemplo, Ctrl+I no ponía cursiva.
  - Comprobado en el navegador: Ctrl+I, Ctrl+B, Ctrl+Z, Ctrl+A y Ctrl+Fin.
- **Atajos repetidos** (374ea88): no había aviso al asignar una tecla que ya usaba otro comando. Ahora sale en rojo, con el nombre del otro comando.

Probado sin encontrar fallos:

- Grabar un atajo personalizado y usarlo en la ventana principal (Ctrl+Shift+H para el resaltado amarillo). Comprobado en: App.
- Restablecer el atajo original con ↺. Comprobado en: App.
- Ctrl+I y Alt+←/→ (atrás y adelante). Comprobado en: App.
- El filtro por tecla y los filtros "Asignados", "Asignados por mí" y "No asignados". Comprobado en: App.

### Complementos principales (activar y desactivar)

Probé en la app a desactivar y volver a activar estos complementos: Bases, Búsqueda, Canvas, Enlaces entrantes, Enlaces salientes, Marcadores, Notas diarias, Paleta de comandos, Recuento de palabras, Selector rápido, Sync y Vista gráfica. Al terminar los dejé como estaban.

Funciona bien:

- Los iconos de la cinta lateral desaparecen y vuelven.
- La pestaña de Búsqueda de la barra lateral desaparece y vuelve.
- El recuento de enlaces entrantes y el de palabras de la barra de estado desaparecen y vuelven.
- Las pestañas de ajustes de cada complemento desaparecen y vuelven.
- Los comandos de la paleta desaparecen y vuelven.

Fallos encontrados y arreglados (1a542db):

- **Nuevo lienzo**: seguía en el menú del explorador de archivos (raíz y carpetas) con Canvas desactivado.
- **Insertar → Nueva base**: seguía en el menú del editor con Bases desactivado.
- **Atajos de complementos desactivados**: con la Paleta desactivada, Ctrl+P abría el diálogo de impresión del navegador. Ahora no hace nada.
  - Ctrl+O, Ctrl+G y Ctrl+Shift+F tampoco abren nada.
  - Ctrl+B y Ctrl+Z siguen funcionando.

**Complementos que faltaban.** Estos seis tenían interruptor en Ajustes pero ninguna función detrás. Ya están implementados y probados en la app, con una bóveda de prueba:

- **Vista de etiquetas**: panel en la barra lateral con las etiquetas anidadas y su recuento. Al pulsar una, se busca con `tag:#etiqueta`.
- **Diapositivas**: presenta la nota a pantalla completa. Las diapositivas se separan con `---`. Se probaron las flechas, Espacio, Fin, Esc y los enlaces a otras notas.
- **Espacios de trabajo**: guarda y carga las pestañas y los paneles. Se guardan en `workspaces.json`, en la carpeta de configuración de la bóveda.
- **Formato de importación Markdown**: convierte la sintaxis de Roam, Bear y Zettelkasten. Muestra antes qué notas cambian y guarda una captura de cada una en Recuperación de archivos.
- **Grabadora de audio**: graba, guarda el archivo como adjunto e inserta un reproductor en la nota. Comprobado en la app con un micrófono real, incluido el permiso y la reproducción. El permiso lo pide ahora una ventana propia de Urano, en el idioma de la app, y se puede quitar en Ajustes → Grabadora de audio.
- **Visor web**: abre los enlaces en una pestaña de Urano, con atrás, adelante, recargar y barra de direcciones. Las páginas no pueden usar las funciones de Urano ni leer archivos; se comprobó con una página de prueba que lo intentaba.

Al desactivarlos desaparecen sus iconos, sus comandos y el panel de etiquetas.

Limitaciones del visor web:

- Solo funciona en Windows. En otros sistemas, los enlaces se abren en el navegador.
- Mientras se escribe dentro de una página web, los atajos de Urano no responden.

Fallos encontrados y arreglados al probarlos:

- **Pestañas al arrancar**: al recargar o reiniciar se perdían las pestañas guardadas.
- **Pantalla completa**: faltaba el permiso de la ventana, así que no funcionaba.

También probé en la app a desactivar y volver a activar Compositor de notas, Creador de notas únicas, Explorador de archivos, Notas aleatorias, Plantillas, Propiedades, Recuperación de archivos y Vista previa. Sus comandos, menús, iconos y paneles desaparecen y vuelven.

### Acerca de

Fallos encontrados y arreglados:

- **Ver licencia**: abría una página inexistente (404), porque apuntaba a la rama `main`. Ahora apunta a `master`. La búsqueda de actualizaciones usaba la misma rama como alternativa.
- **Aceleración por hardware**: desactivarla no tenía efecto y la app seguía usando la GPU. Ahora se aplica a la ventana principal, a la de Ajustes y al visor web al reiniciar.
- **Línea de comandos**: abrir una nota o una ruta relativa no funcionaba, y si la ruta no existía no se avisaba. Además, Ctrl+R volvía a abrir la ruta inicial.
  - `urano.exe <carpeta>` abre esa bóveda.
  - `urano.exe <nota>` abre la nota, si está en una bóveda que ya se haya abierto antes.

Probado sin encontrar fallos: buscar actualizaciones, actualizaciones automáticas (guardar el interruptor), Ayuda, registro de cambios y aviso de arranque lento.

Comprobado en: App.

### Llavero (solo sin sesión iniciada)

- Sin sesión, muestra "Sin conectar" y el botón "Iniciar sesión". Comprobado en: App.
- Cerrar sesión no se probó: el perfil de prueba comparte el llavero de Windows con la app real, y borraría la sesión de Google de verdad.

### Ajustes de cada complemento

Probados en la app, sin encontrar fallos:

- **Canvas**: ubicación de los lienzos nuevos, rueda del ratón, Ctrl + arrastrar, etiquetas, ajuste a cuadrícula y a objetos, y umbral de zoom.
- **Compositor de notas**: enlace, incrustación o nada tras extraer; plantilla; confirmación al combinar.
- **Enlaces entrantes**: mostrarlos en el documento.
- **Notas diarias**: formato (también con carpetas), carpeta, plantilla y abrir al iniciar.
- **Paleta de comandos**: los comandos fijados salen primero.
- **Plantillas**: carpeta y formatos de fecha y hora.
- **Recuperación de archivos**: intervalo, días de historial, límites y limpiar.
- **Selector rápido**: solo existentes y adjuntos.
- **Vista previa de página**: pedir Ctrl, en los nueve contextos. Quité la opción "Esquema", porque Urano no tiene panel de esquema.

### Otros arreglos hechos durante la revisión

- **Cerrar la página de Google sin entrar**: el botón se quedaba bloqueado hasta 5 minutos. Ahora dice "Abrir Google de nuevo" y se puede pulsar cuantas veces haga falta. Probado con tests y respuestas simuladas.
- **Error al iniciar sesión con Google**: desde Llavero, Sincronización y la barra de estado no se avisaba de nada si fallaba. Ahora sale un aviso. Probado en la app con respuestas simuladas de Google.
- **Cerrar sesión durante una sincronización**: seguía subiendo archivos hasta terminar. Ahora se detiene en el archivo en curso. Comprobado con una cuenta real: paró tras 8 de 40 archivos.
- **Sincronización que perdía cambios**: Google tarda unos segundos en anunciar un cambio reciente, y Urano actuaba con datos viejos. Podía sobrescribir lo que otro equipo acababa de subir, sin crear la copia "(Conflicto …)". También podía mandar a `.urano/trash` una nota recién subida desde el mismo equipo. Ahora consulta el archivo en Drive antes de sobrescribirlo o borrarlo.
- **Archivos creados fuera de Urano**: no aparecían hasta pulsar Ctrl+R. Ahora Urano vigila la bóveda, y los archivos que otro programa crea, edita, renombra o borra se actualizan solos. Si la nota abierta tiene cambios sin guardar, se conservan los tuyos.
- **Sugerencias de enlaces `[[`**: la lista se abría solo con pasar el cursor por un enlace. Capturaba las flechas y Enter, y Ctrl+Enter cambiaba el enlace en lugar de abrirlo. Ahora solo se abre al escribir.
- **Abrir un enlace en una pestaña nueva con Ctrl+Enter**: ninguna pestaña quedaba marcada como activa.
- **Propiedades al abrir una nota**: se veía el YAML en lugar del bloque de propiedades.
- **Pestañas** (ef2ae2b): una nota abierta con un lienzo activo no se activaba.
- **Recuperación de archivos** (ef2ae2b): al restaurar una nota desde Ajustes, la ventana principal no la recargaba.
- **Compositor de notas** (ef2ae2b): al fusionar, se perdía la nota de destino.
- **Cambiar de idioma con `tauri dev`** (34e409f): ahora recarga la ventana en lugar de cerrar la app.

---

### Llavero y sincronización

Comprobado en la app con una cuenta real de Google:

- Iniciar sesión, y que la sesión se mantiene al reiniciar. Los tokens se guardan en el Administrador de credenciales de Windows.
- Cerrar sesión desde la ventana de Ajustes: las dos ventanas pasan a "Sin conectar" y no queda ninguna credencial.
- Subir, descargar una bóveda, recibir cambios y borrados de otro dispositivo (simulado con una segunda carpeta) y la subida automática al escribir.
- Conflictos: se conservan las dos versiones.
- Subir 30 notas nuevas en seis tandas, sincronizando dos veces seguidas: ninguna acaba en `.urano/trash`.
- Volver a entrar tras cerrar sesión a mitad de una subida: continúa donde se quedó.
- Los ajustes de la pestaña Sync: sincronización automática, "Sincronizar ahora", "Ver registro" y "Gestionar".

Para iniciar sesión hacen falta `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` en `.env`. La app instalada todavía no los incluye, así que ahí no se puede iniciar sesión.

## 2. Falta por probar

Nada pendiente en Ajustes. Queda por resolver:

- Incluir las credenciales de Google al compilar, para que se pueda iniciar sesión en la app instalada.

### Limitación conocida

- Las bases (`.base`) de Urano se guardan en JSON. Las de Obsidian usan YAML, así que Urano no puede abrirlas.
