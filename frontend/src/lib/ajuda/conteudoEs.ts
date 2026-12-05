// CENTRAL DE AJUDA EM ESPANHOL (05/12/2026, Documento Mestre Parte 9).
// Os mesmos topicos de conteudo.ts (mesmo id), traduzidos. Ao mudar um
// topico em conteudo.ts, atualize aqui tambem; se faltar um topico aqui, a
// ajuda em espanhol mostra o texto em portugues (CentralAjuda/busca).
// Os comandos de voz ficam em portugues: e o idioma que a voz entende.
import type { TextoAjuda } from './conteudo'

export const AJUDA_ES: Record<string, TextoAjuda> = {
  "navegar": {
    "titulo": "Cómo navegar por Rádix",
    "resumo": "El menú de la izquierda lleva a todas las pantallas que su perfil puede usar.",
    "passos": [
      "Use el menú \"Navegación\", a la izquierda, para cambiar de pantalla. En algunas pantallas (Mis imágenes, Compartidas conmigo, Sugerencias) el menú queda contraído, solo con los íconos: haga clic en \"Abrir el menú de navegación\" para ver los nombres.",
      "Cada perfil ve solo las pantallas que puede usar (el estudiante ve, por ejemplo, Banco de imágenes, Mis imágenes y Compartidas conmigo).",
      "Arriba de cada pantalla, \"Volver\" lleva a la pantalla anterior (con los filtros que había usado) e \"Inicio\" lleva directo a su pantalla inicial.",
      "El número al lado de \"Compartidas conmigo\" muestra cuántas imágenes nuevas le llegaron.",
      "Para salir con seguridad, haga clic en \"Salir\", al final del menú."
    ],
    "palavras": "menu menú navegacion navegación pantalla inicio empezar donde esta pantallas barra lateral volver anterior contraido iconos"
  },
  "finalidade": {
    "titulo": "Para qué sirve Rádix Imago",
    "resumo": "Plataforma académica de enseñanza e investigación con radiografías odontológicas anonimizadas.",
    "passos": [
      "Las imágenes sirven para estudio e investigación. No se usan para diagnóstico ni para informes de pacientes.",
      "Todas las imágenes están anonimizadas: ningún dato que identifique al paciente queda disponible (LGPD, ley brasileña de protección de datos).",
      "Cada imagen pasa por curaduría: un curador revisa la anonimización y describe lo que muestra la imagen.",
      "Solo las imágenes aprobadas en la curaduría aparecen en el Banco de imágenes y en la Búsqueda avanzada."
    ],
    "palavras": "sobre que es objetivo lgpd anonimizada anonimizacion privacidad diagnostico informe enseñanza ensenanza investigacion"
  },
  "tema": {
    "titulo": "Cambiar a tema claro u oscuro",
    "resumo": "Por defecto Rádix sigue el tema de su computadora; el botón de la luna/sol lo cambia manualmente.",
    "passos": [
      "Con una \"A\" pequeña en el botón de la luna/sol (arriba de la pantalla), el tema es automático: sigue la configuración de apariencia de su computadora o celular.",
      "Haga clic en el botón para elegir el tema opuesto. Haga clic de nuevo para el otro tema, y una vez más para volver al automático.",
      "Pase el ratón por el botón para ver qué tema está activo.",
      "La elección queda guardada en este navegador."
    ],
    "dica": "En una sala con poca luz, el tema oscuro cansa menos; en un ambiente bien iluminado, el claro suele ser más fácil de leer. Haga pausas: cada 20 minutos, mire a lo lejos durante 20 segundos.",
    "palavras": "tema claro oscuro modo nocturno automatico sistema color fondo blanco negro sol luna apariencia vista cansancio ojos"
  },
  "fotoPerfil": {
    "titulo": "Cambiar o quitar la foto del perfil",
    "resumo": "Desde su nombre, en la esquina superior derecha, en \"Mi perfil\".",
    "passos": [
      "Haga clic en su nombre, en la esquina superior derecha.",
      "Elija \"Mi perfil\".",
      "Haga clic para elegir una foto (JPEG, PNG o WEBP, hasta 5 MB) y después en \"Guardar foto\".",
      "Para quitar la foto actual, use \"Quitar foto actual\"."
    ],
    "palavras": "foto perfil avatar imagen del usuario cambiar foto mi perfil retrato"
  },
  "sair": {
    "titulo": "Salir del sistema",
    "resumo": "Use \"Salir\" en el menú de la izquierda o en el menú de su nombre.",
    "passos": [
      "Haga clic en \"Salir\", al final del menú de la izquierda (o haga clic en su nombre, arriba, y en \"Salir\").",
      "En computadoras compartidas (laboratorio, clínica), salga siempre al terminar."
    ],
    "palavras": "salir cerrar sesion logout desconectar terminar"
  },
  "senha": {
    "titulo": "Olvidé mi contraseña",
    "resumo": "En la pantalla de inicio de sesión, use \"Olvidé mi contraseña\".",
    "passos": [
      "En la pantalla de inicio de sesión, haga clic en \"Olvidé mi contraseña\".",
      "Escriba el correo de su registro y haga clic en \"Enviar instrucciones\".",
      "Abra el correo recibido y siga el enlace para crear una contraseña nueva (mínimo 8 caracteres).",
      "¿No llegó? Revise la carpeta de spam."
    ],
    "palavras": "contraseña contrasena olvide restablecer cambiar recuperar acceso password clave"
  },
  "solicitarAcesso": {
    "titulo": "Cómo pide acceso alguien nuevo",
    "resumo": "Con el formulario \"Solicitar acceso\", en la pantalla de inicio de sesión.",
    "passos": [
      "En la pantalla de inicio de sesión, haga clic en \"Solicitar acceso\".",
      "Complete nombre, correo, contraseña y el tipo de acceso deseado.",
      "Confirme el correo con el enlace recibido (vale por 24 horas).",
      "Después, un administrador revisa la solicitud y habilita el perfil."
    ],
    "palavras": "registro registrarse crear cuenta nuevo usuario solicitar acceso inscribirse alta"
  },
  "bancoImagens": {
    "titulo": "Usar el Banco de imágenes",
    "resumo": "Muestra las imágenes aprobadas por tipo de examen y, al lado de Tomografías, por hallazgo y calidad.",
    "passos": [
      "En el menú, haga clic en \"Banco de imágenes\".",
      "Haga clic en la tarjeta del tipo de examen (Periapicales, Panorámicas, Interproximales, Oclusales o Tomografías): las miniaturas de ese tipo se abren directamente.",
      "Al lado de Tomografías, el cuadro \"Hallazgos y calidad\" lista Anatomía normal, Caries, Lesiones periapicales, Pérdida ósea, Dientes incluidos, Tratamiento endodóntico, Errores técnicos e Imágenes de alta calidad didáctica, cada uno con una descripción corta y la cantidad. Haga clic en uno para ver las imágenes.",
      "Para filtrar más (diente, hallazgo, error técnico...), use el botón \"Búsqueda avanzada\"."
    ],
    "palavras": "banco de imagenes acervo categorias tipo de examen periapical panoramica interproximal oclusal tomografia ver imagenes hallazgos y calidad anatomia normal caries perdida osea errores tecnicos alta calidad"
  },
  "buscaAvancada": {
    "titulo": "Cómo usar la búsqueda avanzada",
    "resumo": "Combine filtros (dientes, tipo de examen, hallazgo, error técnico...) para encontrar imágenes.",
    "passos": [
      "Ábrala con el botón \"Búsqueda avanzada\" del Banco de imágenes.",
      "Elija los filtros que quiera: tipo de examen, dientes, hallazgo, región, error técnico, calidad, sexo, edad...",
      "Para buscar por texto, escriba en \"Buscar por palabras\" (acepta sin acento, plural y sinónimos; los términos del acervo están en portugués).",
      "Haga clic en \"Buscar\". Las imágenes encontradas aparecen en tarjetas justo debajo.",
      "Para empezar de nuevo, haga clic en \"Limpiar filtros\"."
    ],
    "dica": "Para encontrar una imagen específica, escriba en \"Buscar por palabras\" su número (ej.: 125), el ID o el identificador que empieza con RADIX- (el mismo que se muestra en el visor, con el botón \"Copiar\"). Con el teclado: Tab pasa de un filtro a otro y las flechas ← → recorren las opciones.",
    "palavras": "busqueda avanzada buscar filtrar filtros encontrar imagenes hallazgo patologia lesion caries palabra texto como buscar numero de la imagen id identificador radix codigo n.º"
  },
  "buscaDentes": {
    "titulo": "Buscar por diente o grupo de dientes",
    "resumo": "Haga clic en los dientes del odontograma o en un grupo (incisivos, molares...).",
    "passos": [
      "En la búsqueda avanzada, vaya a \"Dientes o grupos de dientes (FDI)\".",
      "Haga clic en un grupo (Incisivos, Caninos, Premolares, Molares, Terceros molares) para marcar todos sus dientes de una vez. Haga clic de nuevo para desmarcar.",
      "O haga clic en cada diente del odontograma (notación FDI, ej.: 36 = primer molar inferior izquierdo).",
      "Para desmarcar todo, haga clic en \"Limpiar dientes\"."
    ],
    "palavras": "diente dientes grupo odontograma fdi numero molar molares incisivo canino premolar tercero muela del juicio cordal arcada cuadrante"
  },
  "buscaTipoErro": {
    "titulo": "Filtrar por tipo de examen y error técnico",
    "resumo": "Al elegir el tipo de examen, la lista de errores técnicos muestra solo los posibles en ese examen.",
    "passos": [
      "En la búsqueda avanzada, elija el \"Tipo de examen\" (o use el ícono de acceso rápido, al final de la línea del título).",
      "La caja \"Error técnico\" pasa a mostrar solo los errores que ocurren en ese tipo de examen.",
      "Elija el error y haga clic en \"Buscar\"."
    ],
    "palavras": "error tecnico errores tipo de examen acceso rapido periapical panoramica corte de cono exposicion posicionamiento"
  },
  "resultados": {
    "titulo": "Seleccionar resultados y verlos en secuencia",
    "resumo": "Marque las imágenes y ábralas todas juntas.",
    "passos": [
      "En los resultados, marque la casilla en la esquina de cada imagen (o use \"Seleccionar todas\").",
      "Haga clic en \"Ver N seleccionadas\": las imágenes se abren a la izquierda, con los datos de la curaduría a la derecha y las marcaciones del curador ya activadas. Las flechas ← → pasan a la siguiente.",
      "\"Trabajar con la imagen\" abre el visor completo, con todas las herramientas.",
      "Con imágenes marcadas, \"Compartir\" envía las imágenes a colegas o a un grupo.",
      "Para desmarcar, use \"Limpiar selección\"."
    ],
    "palavras": "resultados seleccionar marcar varias todas secuencia abrir imagenes tarjeta informacion i descripcion enviar a personas grupos panel curaduria al lado marcaciones activadas trabajar con la imagen"
  },
  "salvarMinhas": {
    "titulo": "Guardar imágenes en Mis imágenes",
    "resumo": "Guarde imágenes de la búsqueda en su lista personal para estudiar después.",
    "passos": [
      "En los resultados de la búsqueda, seleccione las imágenes y use \"Guardar en Mis imágenes\".",
      "O, dentro del visor, haga clic en \"★ Mis imágenes\".",
      "Las imágenes que ya estaban en su lista no se duplican.",
      "Después, abra el menú \"Mis imágenes\" para encontrarlas."
    ],
    "palavras": "guardar salvar favorito favoritos mis imagenes lista personal estrella agregar"
  },
  "minhasImagens": {
    "titulo": "Usar la pantalla Mis imágenes",
    "resumo": "Su lista personal de imágenes guardadas, con descripción, expandir y quitar.",
    "passos": [
      "En el menú, haga clic en \"Mis imágenes\".",
      "Haga clic en la \"i\" de una tarjeta para abrir la descripción de la imagen a su lado. La ventana se puede arrastrar por la barra de arriba y se cierra con un clic.",
      "Haga clic en el ícono de expandir (flechas) para ver la imagen grande en la mitad izquierda de la pantalla y la descripción en la mitad derecha.",
      "Marque varias imágenes y use \"Ver seleccionadas\" para recorrerlas."
    ],
    "palavras": "mis imagenes guardadas lista personal expandir ampliar pantalla completa informacion i descripcion"
  },
  "removerMinhas": {
    "titulo": "Borrar (quitar) una imagen de Mis imágenes",
    "resumo": "Haga clic en la \"x\" roja de la tarjeta de la imagen.",
    "passos": [
      "Abra \"Mis imágenes\" en el menú.",
      "En la tarjeta de la imagen, haga clic en la \"x\" roja (esquina inferior derecha).",
      "La imagen sale solo de SU lista. Sigue en el Banco de imágenes y puede guardarse de nuevo cuando quiera."
    ],
    "dica": "Sus anotaciones sobre la imagen no se borran con ella: si guarda la imagen de nuevo, siguen ahí.",
    "palavras": "borrar quitar eliminar sacar suprimir imagen mis imagenes x lista"
  },
  "emailImagens": {
    "titulo": "Enviar imágenes por correo",
    "resumo": "Desde el visor (una imagen) o desde Mis imágenes (varias seleccionadas).",
    "passos": [
      "Una imagen: en el visor, haga clic en \"✉ Enviar por correo\". Va al correo de su registro.",
      "Varias: en Mis imágenes, marque las imágenes y haga clic en \"✉ Correo (N)\".",
      "Las tomografías (varios cortes) no van por correo: use los botones de descarga (ZIP) en el visor."
    ],
    "palavras": "correo email e-mail enviar mandar mensaje imagenes"
  },
  "visualizador": {
    "titulo": "Usar el visor de imágenes",
    "resumo": "Abre la imagen en tamaño grande, con zoom, contraste y cambio entre imágenes.",
    "passos": [
      "Abra una imagen desde los resultados de la búsqueda, desde Mis imágenes o desde Compartidas conmigo.",
      "Use la rueda del ratón y las herramientas de arriba del visor para zoom, contraste, girar y medir.",
      "Las flechas ← → del teclado pasan a la imagen anterior/siguiente.",
      "Esc cierra el visor. El botón \"Pantalla completa\" ocupa toda la pantalla."
    ],
    "dica": "El \"N.º de la imagen\" y el identificador RADIX-… aparecen completos, cada uno con el botón \"Copiar\" - útil para encontrar la misma imagen después en la búsqueda. Las tomografías tienen varios cortes: use la rueda del ratón o RePág / AvPág (vea también el tema \"Tomografía: planos, espesor y ventanas\").",
    "palavras": "visor ver imagen abrir ampliar zoom contraste girar medir ohif pantalla completa flechas teclado siguiente anterior tomografia cortes copiar numero identificador radix id"
  },
  "layoutVisualizador": {
    "titulo": "Ver varias imágenes lado a lado",
    "resumo": "Elija el diseño de la pantalla (cuántas imágenes al mismo tiempo).",
    "passos": [
      "En el visor, abra el botón de diseño de la pantalla.",
      "Elija un diseño listo o, en \"Personalizar\", pase el ratón por la cuadrícula y haga clic en filas × columnas.",
      "Cada cuadro muestra una de las imágenes seleccionadas."
    ],
    "palavras": "diseño diseno lado a lado varias imagenes cuadricula comparar dos cuatro cuadros mosaico"
  },
  "tomografia": {
    "titulo": "Tomografía: planos, espesor y ventanas",
    "resumo": "Axial, Sagital, Coronal y 3D lado a lado; se puede ampliar un plano, engrosar el corte y ajustar las ventanas.",
    "passos": [
      "Abra la tomografía en la Estación de trabajo: los planos Axial, Sagital, Coronal y 3D aparecen juntos.",
      "Para ver un plano grande, haga doble clic en él. Otro doble clic vuelve a los cuatro.",
      "En \"Espesor del corte\", elija los milímetros y el modo (MIP, Media o MinIP) para sumar cortes vecinos.",
      "Las ventanas \"Hueso\", \"Partes blandas\", \"Dientes\" e \"Implante\" cambian el contraste; el botón derecho del ratón también ajusta brillo y contraste."
    ],
    "dica": "Las medidas en milímetros vienen del propio examen (DICOM). Uso educativo: no están validadas para planificación clínica.",
    "palavras": "tomografia tc tchc cbct axial sagital coronal 3d ampliar plano doble clic espesor mip minip media corte grueso ventana hueso partes blandas dientes implante contraste brillo ajustar"
  },
  "marcacoesCurador": {
    "titulo": "Ver las marcaciones y la descripción del curador",
    "resumo": "La \"i\" muestra la descripción; la tecla K activa y desactiva las marcaciones en la imagen.",
    "passos": [
      "En el visor, haga clic en el sello \"i\" en la esquina de la imagen para abrir la descripción de la curaduría (tipo, dientes, hallazgo, alteraciones, descripción...).",
      "El número al lado de la \"i\" es la cantidad de marcaciones hechas por el curador.",
      "Presione K (o use el botón de marcación) para mostrar u ocultar las marcaciones sobre la imagen.",
      "En la descripción, pase el ratón por \"Marcación N\" para destacarla; haga clic para ver solo esa.",
      "El \"?\" al lado de una marcación explica el hallazgo: definición, principales hallazgos radiográficos y una ilustración; cuando hay material del diente marcado, muestra también su anatomía. Las ilustraciones son didácticas, no exámenes reales."
    ],
    "palavras": "marcacion marcaciones curador lesion marcada descripcion informacion i tecla k mostrar ocultar hallazgo interrogacion ? explicacion definicion anatomia diente ilustracion hallazgos radiograficos"
  },
  "baixar": {
    "titulo": "Descargar imágenes",
    "resumo": "Desde el visor o desde el menú \"Guardar como\" de los resultados.",
    "passos": [
      "Una imagen: en el visor, haga clic en \"⬇ Descargar\".",
      "Tomografías: use \"⬇ Descargar imágenes (ZIP)\" o \"⬇ Descargar DICOM (ZIP)\".",
      "Varias: en los resultados de la búsqueda, seleccione las imágenes, use \"Guardar como\" y elija ZIP o PDF, con o sin la descripción de la curaduría."
    ],
    "dica": "El material es solo para enseñanza e investigación: no lo comparta fuera del contexto académico.",
    "palavras": "descargar bajar guardar archivo zip pdf dicom exportar computadora"
  },
  "imprimir": {
    "titulo": "Imprimir imágenes o guardar en PDF",
    "resumo": "En \"Guardar como\": con la descripción o solo las imágenes.",
    "passos": [
      "En los resultados de la búsqueda (o en el visor), abra \"Guardar como\" e \"Imprimir\".",
      "Elija \"Todas las encontradas\" o \"Solo las seleccionadas\", con o sin la descripción de la curaduría.",
      "En la ventana que se abra, elija la impresora. Para PDF, en \"Destino\" elija \"Guardar como PDF\".",
      "Todas las páginas salen con el aviso de uso académico."
    ],
    "dica": "La impresión lleva la descripción de la curaduría, no sus anotaciones personales.",
    "palavras": "imprimir impresion impresora papel pdf hoja pagina"
  },
  "fazerAnotacao": {
    "titulo": "Hacer anotaciones en una imagen",
    "resumo": "En la ventana de información (la \"i\"), en \"Mis anotaciones\", haga clic en el lápiz.",
    "passos": [
      "Abra la ventana de información de la imagen haciendo clic en la \"i\".",
      "En \"Mis anotaciones\", haga clic en el ícono del lápiz.",
      "Escriba la anotación y haga clic en \"Guardar\" (o Ctrl+Enter).",
      "Para cambiar una anotación, haga clic en su texto."
    ],
    "dica": "Sus anotaciones son privadas: solo usted las ve, salvo que comparta la imagen con alguien.",
    "palavras": "anotacion anotaciones nota notas anotar escribir comentario observacion lapiz estudio mis anotaciones"
  },
  "apagarAnotacao": {
    "titulo": "Borrar anotaciones",
    "resumo": "Haga clic en la papelera al lado de la anotación y de nuevo para confirmar.",
    "passos": [
      "Abra la ventana de información de la imagen (la \"i\").",
      "En \"Mis anotaciones\", haga clic en la papelera al lado de la anotación.",
      "El botón se pone rojo con \"¿Borrar?\": haga clic de nuevo para confirmar.",
      "Para borrar todas de una vez, use \"Borrar todas\" (también pide el segundo clic).",
      "Con una anotación abierta para editar, el botón \"Borrar\" también aparece al lado de Cancelar y Guardar."
    ],
    "dica": "Útil para anotaciones provisionales: borre lo que ya no quiere guardar.",
    "palavras": "borrar anotacion anotaciones eliminar quitar suprimir nota papelera sacar limpiar borrar todas"
  },
  "anotacaoNaImagem": {
    "titulo": "Hacer anotaciones personales sobre la imagen",
    "resumo": "En el visor, sus anotaciones quedan en \"Mis anotaciones\", en el panel de información de la imagen.",
    "passos": [
      "En el visor, abra el panel de información de la imagen (la \"i\" sobre la imagen).",
      "En \"Mis anotaciones\", haga clic en \"Hacer una anotación\", escriba el texto y haga clic en \"Guardar\".",
      "Para editar, haga clic en la anotación; para borrar, use \"Borrar\".",
      "Solo usted ve sus anotaciones."
    ],
    "palavras": "anotacion en la imagen punto flecha dibujar marcar lugar color texto siempre visible alfiler"
  },
  "compartilhar": {
    "titulo": "Compartir una imagen con otra persona",
    "resumo": "En la ventana de información (la \"i\"), use \"Compartir\"; para varias imágenes, \"Compartir\" en los resultados.",
    "passos": [
      "Abra la ventana de información de la imagen en el visor (la \"i\").",
      "En la barra de acciones de la ventana, haga clic en \"Compartir\", escriba el correo de registro de la persona y, si quiere, un mensaje.",
      "La persona ve la imagen y sus anotaciones (solo lectura) en \"Compartidas conmigo\".",
      "Para enviar varias imágenes de una vez, márquelas en los resultados y use \"Compartir\" (personas o grupos).",
      "Para deshacer, abra \"Compartir\" de nuevo y haga clic en \"deshacer\" al lado del nombre."
    ],
    "dica": "Si la persona todavía no está registrada, use \"Invitar a alguien\": el enlace lleva solo al registro; después de la aprobación, comparta de nuevo.",
    "palavras": "compartir enviar a colega profesor alumno mostrar mandar imagen anotaciones deshacer varias imagenes personas grupos invitar barra de acciones"
  },
  "compartilhadasComigo": {
    "titulo": "Ver y quitar imágenes compartidas conmigo",
    "resumo": "\"Compartidas conmigo\" tiene dos pestañas: Imágenes y Láminas.",
    "passos": [
      "En el menú, haga clic en \"Compartidas conmigo\" (el número indica cuántas son nuevas).",
      "En la pestaña \"Imágenes\": la \"i\" de la tarjeta abre al lado la descripción de la imagen y las anotaciones de quien la envió; el ícono de expandir muestra la imagen grande a la izquierda y la descripción a la derecha.",
      "Para quitar una imagen de su lista, haga clic en la \"x\" roja.",
      "En la pestaña \"Láminas\" quedan las láminas que otras personas le enviaron: ábralas en PDF o PNG. El enlace que llega por correo abre directamente en esta pestaña."
    ],
    "palavras": "compartidas conmigo recibidas recibi enviaron para mi quitar borrar abrir expandir anotaciones colega laminas recibidas pestaña lamina pdf png"
  },
  "apagarAnotacaoRecebida": {
    "titulo": "Borrar anotaciones de quien compartió conmigo",
    "resumo": "Desaparece solo de su vista (ej.: para imprimir sin ellas); quien la escribió sigue con la anotación.",
    "passos": [
      "En \"Compartidas conmigo\", haga clic en la \"i\" de la tarjeta de la imagen.",
      "En \"Anotaciones de <nombre>\", haga clic en la papelera al lado de la anotación y de nuevo en \"¿Borrar?\" para confirmar.",
      "Para quitar todas de una vez, use \"Borrar todas\" (también pide el segundo clic).",
      "¿Cambió de idea? Haga clic en \"Mostrar las borradas\" para ver todas de nuevo."
    ],
    "dica": "Usted nunca borra la anotación de otra persona: solo deja de aparecerle a usted. Las anotaciones nuevas de quien compartió siguen apareciendo.",
    "palavras": "borrar eliminar quitar esconder ocultar anotacion anotaciones recibida compartida colega profesor remitente imprimir papelera"
  },
  "responderCompartilhamento": {
    "titulo": "Responder a quien compartió una imagen conmigo",
    "resumo": "Botón de flecha en la tarjeta (o \"Responder a…\" en la ventana de la \"i\"), sin escribir correo.",
    "passos": [
      "En \"Compartidas conmigo\", haga clic en el botón de flecha (↩) de la tarjeta, o abra la \"i\" y use \"Responder a <nombre>\".",
      "Escriba la respuesta y haga clic en \"Enviar\" (o Ctrl+Enter).",
      "La imagen vuelve a quien la envió, con su respuesta como mensaje y sus anotaciones.",
      "La persona la recibe en \"Compartidas conmigo\", marcada como nueva, y puede responder de vuelta."
    ],
    "palavras": "responder respuesta devolver mensaje conversar profesor colega quien envio remitente correo"
  },
  "curadoria": {
    "titulo": "Hacer la curaduría de una imagen",
    "resumo": "Imagen en la mitad izquierda, ficha de curaduría a la derecha; el foco muestra el ítem de turno.",
    "passos": [
      "En el menú, haga clic en \"Curaduría\" y elija la modalidad (Periapical, Interproximal, Oclusal, Panorámica, Tomografía o Todas). Las cinco aparecen siempre, con la cantidad de cada una en la cola.",
      "La imagen queda en la mitad izquierda y la ficha a la derecha. El foco ilumina un ítem por vez, empezando por \"Anonimización validada\".",
      "Complete el ítem (tipo, dientes, hallazgo, alteraciones, error técnico, descripción...). ↑ ↓ o Tab pasan de un ítem a otro.",
      "Al final de la ficha están \"Guardar\", \"Aprobar\" y \"Solicitar segunda opinión\". En el ítem \"Aprobar\", Enter aprueba (antes, Rádix verifica si falta algo).",
      "Use \"← Imagen X de Y →\", al lado del micrófono, para cambiar de imagen. \"Inicio\" lleva directo a su pantalla inicial."
    ],
    "dica": "Aprobar es siempre manual: nada se aprueba solo, ni por voz ni por macro. En la tomografía, la pestaña \"Pintura\" permite pintar estructuras en los cortes y verlas en 3D.",
    "palavras": "curaduria curar ficha informar aprobar guardar foco completar anonimizacion validada siguiente imagen modalidad elegir cola tomografia periapical panoramica pintura 3d"
  },
  "curadoriaTeclado": {
    "titulo": "Atajos de teclado de la curaduría",
    "resumo": "Toda la curaduría con el teclado, sin ratón.",
    "passos": [
      "Espacio: abre o pausa el micrófono (curaduría por voz).",
      "↑ ↓ o Tab: pasan al ítem siguiente/anterior de la ficha.",
      "← →: cambian la opción del ítem iluminado (tipo, sexo, calidad) o recorren las opciones (dientes, errores técnicos).",
      "Enter: confirma el ítem iluminado y el foco pasa al siguiente (anonimización, tipo, edad, sexo, calidad). En dientes y errores, Enter marca la opción del cursor; ↓ avanza. En el ítem \"Aprobar\", Enter hace la aprobación final.",
      "En la edad, basta escribir el número y presionar Enter."
    ],
    "palavras": "teclado atajos teclas espacio enter flechas tab curaduria rapida sin raton"
  },
  "curadoriaVoz": {
    "titulo": "Curaduría por voz",
    "resumo": "Presione Espacio, diga el ítem iluminado y el foco pasa solo al siguiente. Por ahora la voz entiende comandos en portugués.",
    "passos": [
      "En la curaduría, presione Espacio (o haga clic en el círculo del micrófono) para abrir el micrófono.",
      "Diga el valor del ítem iluminado, por ejemplo: \"ok\" (anonimización), \"pan\" (tipo), \"dentes 36 e 37\", \"qualidade boa\".",
      "Haga una pausa corta: Rádix entiende, completa y el foco pasa al siguiente ítem.",
      "Para decir que no hay nada: \"não\", \"sem erro técnico\", \"sem descrição\" o \"sem observações\".",
      "Texto corrido: \"descrição: ...\" y termine con \"fim\". Comandos: \"desfazer\", \"salvar\", \"próxima seção\"."
    ],
    "dica": "El audio se transcribe en el propio servidor de Rádix y no se guarda. Las palabras parecidas se convierten en una duda para que usted la confirme.",
    "palavras": "voz hablar microfono audio dictar dictado comando habla whisper espacio reconocimiento portugues"
  },
  "macrosComoLaudar": {
    "titulo": "Usar macros y la guía \"Cómo informar\"",
    "resumo": "Las macros completan la ficha con frases listas; \"Cómo informar\" muestra el paso a paso.",
    "passos": [
      "Al lado del micrófono, haga clic en \"⚡ Macros\" y elija la frase lista (o diga \"macro <nombre>\").",
      "La macro solo completa el borrador: revise y apruebe manualmente.",
      "\"Cómo informar\" abre una guía por pasos; las flechas ← → pasan las páginas y Esc cierra.",
      "Para crear o editar macros, use el menú \"Macros\"."
    ],
    "palavras": "macro macros frase lista modelo como informar guia paso a paso informe"
  },
  "descartarSegunda": {
    "titulo": "Descartar una imagen o pedir segunda opinión",
    "resumo": "\"Descartar\" está al lado de Macros; \"Solicitar segunda opinión\" está al final de la ficha.",
    "passos": [
      "Imagen sin condiciones de uso: haga clic en \"Descartar\" (al lado de Macros) e informe el motivo.",
      "Si tiene dudas: al final de la ficha, haga clic en \"Solicitar segunda opinión\" y explique el motivo.",
      "Otro curador abre la solicitud en el menú \"Segunda opinión\" - la imagen pendiente se le abre, incluso antes de aprobada - y responde \"De acuerdo\" o \"En desacuerdo\"."
    ],
    "palavras": "descartar descarte eliminar imagen mala segunda opinion duda otro curador de acuerdo desacuerdo dictamen"
  },
  "enviarDicom": {
    "titulo": "Enviar una imagen DICOM nueva",
    "resumo": "En \"Imágenes recibidas\", use \"Enviar imagen DICOM\".",
    "passos": [
      "En el menú, haga clic en \"Imágenes recibidas\".",
      "En \"Enviar imagen DICOM\", elija el archivo y haga clic en \"Enviar imagen\".",
      "La imagen se anonimiza automáticamente antes de quedar disponible, y el envío queda registrado en la auditoría.",
      "Después aparece en la cola de la curaduría. La lista muestra el estado de anonimización y de curaduría."
    ],
    "palavras": "enviar cargar subir dicom imagen nueva importar imagenes recibidas archivo"
  },
  "vocabulario": {
    "titulo": "Vocabulario controlado",
    "resumo": "Convierte textos libres repetidos en términos oficiales (filtro de búsqueda y voz).",
    "passos": [
      "En el menú, haga clic en \"Vocabulario\".",
      "En \"Términos libres más usados\", haga clic en \"Promover\" en el texto que debe convertirse en término oficial.",
      "Informe categoría y sinónimos y haga clic en \"Crear término\".",
      "Revise las fichas sugeridas y vincúlelas al término. Nada se vuelve oficial sin su aprobación."
    ],
    "palavras": "vocabulario termino oficial sinonimo sinonimos estandarizar promover terminos libres"
  },
  "relatorios": {
    "titulo": "Informes e indicadores",
    "resumo": "Números de la curaduría: acervo curado por tipo, hallazgo y calidad, curadurías concluidas por curador y sus estadísticas del mes.",
    "passos": [
      "En el menú, haga clic en \"Informes\".",
      "Los números del acervo y de \"Curadurías concluidas por curador\" cuentan solo las fichas aprobadas. Abrir una imagen no cuenta como curaduría, y los usuarios de demostración quedan fuera.",
      "Cada gráfico explica el criterio usado debajo del título.",
      "En \"Mis estadísticas\" aparecen sus aprobaciones del mes y su posición (sin mostrar el desempeño de los demás)."
    ],
    "palavras": "informe informes indicadores estadisticas numeros graficos productividad cantidad criterio aprobadas concluidas curador acervo curado"
  },
  "usuarios": {
    "titulo": "Aprobar solicitudes de acceso y gestionar usuarios",
    "resumo": "En la pantalla \"Usuarios\": aprobar, rechazar, crear, editar, bloquear y eliminar.",
    "passos": [
      "En el menú, haga clic en \"Usuarios\".",
      "En \"Solicitudes de acceso pendientes\", haga clic en \"Aprobar\" (eligiendo el perfil) o \"Rechazar\" (con el motivo).",
      "Use \"Nuevo usuario\" para registrar a alguien directamente.",
      "En la lista, use \"Editar\", \"Bloquear/Activar\" o \"Eliminar\". El historial de eliminados queda en \"Ver usuarios eliminados\"."
    ],
    "palavras": "usuarios usuario aprobar rechazar solicitud acceso perfil bloquear desbloquear eliminar crear registro nuevo"
  },
  "auditoria": {
    "titulo": "Consultar la auditoría",
    "resumo": "Registro de quién hizo qué y cuándo (inicio de sesión, envíos, curaduría, usuarios).",
    "passos": [
      "En el menú, haga clic en \"Auditoría\".",
      "Filtre por acción, resultado y período (fecha inicial y final) y haga clic en \"Filtrar\".",
      "Haga clic en \"Detalles\" en una línea para ver el registro completo."
    ],
    "palavras": "auditoria log registro historial seguridad trazabilidad quien hizo acceso inicio de sesion falla"
  },
  "painelIntegracoes": {
    "titulo": "Panel administrativo, integraciones y configuración",
    "resumo": "Visión general de la plataforma y situación de los servicios (Orthanc, OHIF, API...).",
    "passos": [
      "\"Panel administrativo\": totales, alertas de seguridad y atajos de gestión.",
      "\"Integraciones\": muestra si cada servicio está en línea. Use \"Actualizar estado\" para verificar de nuevo.",
      "\"Configuración\": muestra los parámetros del servidor (solo lectura; los cambios requieren soporte técnico)."
    ],
    "palavras": "panel administrativo integraciones configuracion servicios estado en linea orthanc ohif servidor alerta"
  }
}
