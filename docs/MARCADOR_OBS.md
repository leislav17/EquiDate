# Marcador de resultados provisorios para OBS

1. En **Cargar resultados en vivo**, elegí la prueba y usá **Copiar enlace para transmisión**.
2. En OBS Studio: **Fuentes → + → Navegador**. Pegá el enlace, usá 480 × 460 px como punto de partida y ubicá la fuente al costado en la escena de video. No hace falta CSS personalizado.
3. El marcador muestra **En pista** y **Último resultado** (última marca pública guardada), sin clasificación. Se actualiza aproximadamente cada 5 segundos y no usa el usuario de carga. Si se deja de compartir el vivo o se publican resultados oficiales asociados a esa prueba, el marcador queda transparente.
4. **Ver marcador** abre el enlace con diagnóstico de visibilidad para el operador (no se copia ese diagnóstico a OBS). En TEST, la protección de Netlify es independiente de EquiDate y se debe respetar al probar la fuente.

No se modifica el orden original, no se publican resultados oficiales desde acá y no se enlazan otras pruebas automáticamente. Para probar en ensayo, comparar cuándo aparece el último resultado en relación con la imagen de la cámara y comprobar que se lea en un teléfono.

### Zócalo de ingreso

En **Resultados en vivo → Transmisión para OBS → Zócalo de ingreso**, copiá el enlace a una fuente de navegador de **1920 × 1080**. La fuente es transparente y muestra al binomio que figura en pista; sin binomio queda solo la ficha de la prueba. Si se marca «Prueba detenida» o «Acondicionamiento de pista», ese aviso ocupa la banda azul sin mover el binomio del vivo. Ambas bandas se ocultan cuando se deja de compartir el vivo o al terminar la prueba. La banda azul sale hacia la izquierda antes de que entre el siguiente binomio. No mueve el cursor ni modifica resultados.

Si dejás los campos vacíos, se usan el nombre de la prueba y la categoría del binomio. Los campos manuales y los dos logos opcionales (transmisión a la izquierda, club a la derecha) se aplican al pulsar **Guardar**. El enlace sigue siendo el mismo y trae los cambios al volver a consultar. Los enlaces antiguos con opciones en la URL todavía funcionan; la configuración guardada prevalece. Los logos se eligen del catálogo de Sponsors o se adjuntan desde el selector. Los adjuntos son reutilizables en las pruebas del mismo concurso y no modifican el catálogo de Sponsors. **Ver zócalo** abre la vista previa; en TEST tiene controles de simulación.

En pruebas con desempate, usá **480 × 560 px** para **Resultados en vivo** en OBS. La lista de participantes muestra hasta quince por tanda, con jinete y caballo en la misma fila; si hay más, la lista rota sola e incluye la tanda final aunque tenga menos de quince. El TOP 3 tiene el mismo ancho que la lista de desempate. La clasificación mantiene su diseño.

### Orden de ingreso: gráfica de bandas

Usá una fuente de navegador de **1920 × 1080**. La lista muestra los datos de la prueba a la izquierda, el título a la derecha, hasta 10 binomios por tanda y categoría y club en columnas separadas. En **Transmisión para OBS → Orden de ingreso** podés elegir o adjuntar un logo y guardarlo. Ese ajuste no cambia el zócalo de ingreso ni el listado oficial, y no requiere volver a copiar el enlace.
