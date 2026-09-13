# Información editable de cada plan

## Objetivo
Hacer que toda la información visible en la selección de planes salga directamente de la edición del producto, sin deducir “pantallas” a partir de textos como “15 días”.

## Cambios
- Añadir a cada producto campos editables para:
  - título o duración mostrada;
  - texto destacado, por ejemplo “Más barato” o “Más elegido”;
  - descripción breve;
  - cantidad de pantallas;
  - calidad, por ejemplo “Full HD” o “4K + HDR”.
- Mantener el precio en dólares editable como actualmente y conservar la conversión automática a bolívares.
- Mostrar esos campos en la ventana **Editar producto** del inventario administrativo.
- Actualizar la selección de planes para leer únicamente los valores guardados, evitando inferencias desde nombres o duraciones.
- Aplicar el mismo modelo en el resumen del plan añadido al carrito para que no existan textos contradictorios.

## Datos y seguridad
- Ampliar el catálogo de productos con columnas opcionales para la información visual del plan.
- Mantener las políticas y permisos actuales del catálogo: lectura pública y edición solo administrativa.
- Conservar compatibilidad con productos existentes: si un dato opcional está vacío, esa etiqueta no se muestra.

## Verificación
- Confirmar que “15 días” no vuelva a aparecer como “15 pantallas”.
- Editar un producto desde el panel y comprobar que cada cambio aparece en la selección de planes.
- Revisar la vista en escritorio y móvil, además de la compilación y los errores del navegador.
