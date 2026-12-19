# Revisión de Ajustes de Urano: lo probado y lo pendiente

Última actualización: 18-12-2026.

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
  - Este arreglo **solo se comprobó con tests**, no en la app.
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

### Otros arreglos hechos durante la revisión

- **Pestañas** (ef2ae2b): una nota abierta con un lienzo activo no se activaba.
- **Recuperación de archivos** (ef2ae2b): al restaurar una nota desde Ajustes, la ventana principal no la recargaba.
- **Compositor de notas** (ef2ae2b): al fusionar, se perdía la nota de destino.
- **Cambiar de idioma con `tauri dev`** (34e409f): ahora recarga la ventana en lugar de cerrar la app.

---

## 2. Falta por probar

### Llavero

- Ver el estado de Google Drive ("Conectado" / "No conectado").
- Botón **Iniciar sesión**. Necesita que **tú** inicies sesión con Google: yo no lo hago por ti.
- Botón **Revocar**: cerrar la sesión y comprobar que la sincronización se detiene.
- Comprobar que el estado se actualiza a la vez en la ventana de Ajustes y en la principal.

### Acerca de

- Buscar actualizaciones y activar o desactivar las actualizaciones automáticas.
- Botones "Ayuda", "Ver licencia" y "Registro de cambios".
- Sección Avanzado: aviso de arranque lento, CLI y aceleración por hardware.

### Complementos principales

- Activar y desactivar cada complemento, y comprobar que su función aparece o desaparece: botones de la cinta, comandos y paneles.
- Complementos que vienen desactivados: Prefijo Zettelkasten, Presentaciones, Espacios de trabajo, Importador de Markdown, Grabadora de audio, Nota aleatoria y Navegador web.

### Ajustes de cada complemento

- Canvas
- Compositor de notas: el resto de opciones (la fusión ya se arregló).
- Enlaces entrantes
- Notas diarias: carpeta, formato de fecha y plantilla.
- Paleta de comandos: comandos fijados.
- Plantillas: carpeta y formatos de fecha y hora.
- Recuperación de archivos: el resto de opciones (restaurar ya se arregló).
- Selector rápido
- Vista previa de página: la opción de pedir Ctrl.
- Sincronización: necesita la sesión de Google del Llavero.

### Pendientes de pestañas ya revisadas

- **Archivos excluidos**: probarlo en la app (por ahora solo tiene tests).
- **Atajos de teclado**:
  - Probar en la app de escritorio Ctrl+I, Ctrl+Enter (abrir el enlace en una pestaña nueva) y Alt+←/→ (atrás y adelante).
  - Probar el filtro por tecla (el icono del teclado) y los filtros "Asignados", "Asignados por mí" y "No asignados".

### Fallo visto pero sin investigar

- Los archivos creados fuera de Urano, por ejemplo desde el Explorador de Windows, no aparecían en el árbol de archivos hasta pulsar Ctrl+R.
