# Marcador de resultados provisorios para OBS

1. En **Cargar resultados en vivo**, elegí la prueba y usá **Copiar enlace para transmisión**.
2. En OBS Studio: **Fuentes → + → Navegador**. Pegá el enlace, usá 320 × 460 px como punto de partida y ubicá la fuente al costado en la escena de video. No hace falta CSS personalizado.
3. El marcador muestra **En pista** y **Último resultado** (última marca pública guardada), sin clasificación. Se actualiza aproximadamente cada 5 segundos y no usa el usuario de carga. Si se deja de compartir el vivo o se publican resultados oficiales asociados a esa prueba, el marcador queda transparente.
4. **Ver marcador** abre el enlace con diagnóstico de visibilidad para el operador (no se copia ese diagnóstico a OBS). En TEST, la protección de Netlify es independiente de EquiDate y se debe respetar al probar la fuente.

No se modifica el orden original, no se publican resultados oficiales desde acá y no se enlazan otras pruebas automáticamente. Para probar en ensayo, comparar cuándo aparece el último resultado en relación con la imagen de la cámara y comprobar que se lea en un teléfono.
