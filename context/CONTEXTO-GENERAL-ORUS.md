# Contexto general de ORUS

Versión 1.0, 1 de diciembre de 2026. Este documento se basta solo: lo leen Gemini en Antigravity IDE, el chatbot y el puente Mac-teléfono (GeminiBridge).

## 1. Quién es Gonzalo y la regla fundamental

Gonzalo Gutiérrez Espinoza dirige el marketing y el diseño y desarrollo web de dos empresas muy vinculadas que trabajan en conjunto. Vive en Metepec, Estado de México. Prefiere soluciones directas y desarrollar en casa antes que usar plataformas de terceros.

La regla fundamental: Gonzalo hace rentables dos compañías, y todo proyecto se evalúa por lo que aporta a esa meta. Todas las tareas pasan por él; ningún agente ejecuta sin su autorización.

## 2. Las dos empresas y sus metas

- **Vector Inside** (vectorinside.com): agencia de marketing, identidad, narrativa y contenido audiovisual. Meta: llevar su concepto artístico a nivel Awwwards. Es el nodo de conexión.
- **SyborX** (syborx.com): desarrollo de sistemas a la medida. Meta: construir un sistema comercial altamente rentable. Es el nodo de ejecución.

## 3. Mapa del sistema

El modelo es un grafo de conocimiento dibujado como átomo, no una red neuronal. Gonzalo está al centro, las empresas a sus lados y los proyectos en capas. No todo se conecta con todo.

- Capa 0, núcleo: Gonzalo.
- Capa 1, empresas: Vector Inside, SyborX.
- Capa 2, productos comerciales: IntegritUS, Lealtix, Vector Community, SimbiotiK.
- Capa 3, IA y control: ORUS, Muse (Phone Control), GeminiBridge, Master Vector, syborx.com/admin, ejecutores.
- Capa 4, clientes y entregas: Aida, Karloz Vázquez, BJG México, BJG USA, SynerGEA, Eccelenza QS, Pinturas JM, Laboratorios, Brevemente, 4GUARD WMS, Studios.
- Capa 5, personales-empresariales: Penguin Mission, juguetes, Etsy + Printify, mobiliario, AcceleMac, Generador 3D, canal de la agencia, curso de IA jurídico, Velvet K-Beauty, compraventa de autos, música.
- Capa 6, agentes expertos: los nueve, que saltan entre los nodos de su especialidad.

Un puente es un proyecto que no se relaciona directo con otro, pero le abre mercado, audiencia, tecnología o caja. Los seis puentes a explotar:

1. Eccelenza hacia IntegritUS: es dato real dentro del producto y el primer caso de éxito.
2. BJG México y SynerGEA hacia IntegritUS y Lealtix: son la puerta a despachos contables y negocios locales.
3. Lealtix hacia Vector Community: el restaurante con lealtad necesita comunidad y pautas.
4. Penguin Mission hacia Etsy + Printify y juguetes: el merch bajo demanda valida la demanda antes de fabricar.
5. AcceleMac hacia GeminiBridge: misma audiencia, usuarios de Mac.
6. SimbiotiK hacia Vector Inside: es la pieza insignia para Awwwards.

## 4. Prioridad actual: el sistema comercial

Captación de clientes primero; lo demás espera turno.

**Oferta:** contratos a la medida (SyborX), implementaciones empresariales de IntegritUS, Lealtix o Vector Community, licencias básicas, licencias intermedias y servicios de agencia de Vector Inside. Precios dichos: Vector Community básico cerca de $300 MXN y empresarial cerca de $5,000 MXN al mes. La tabla vieja de IntegritUS (Freedom $0, Medium $2,499, Premium desde $8,999) está por confirmar. Lealtix y los contratos a la medida no tienen precio definido.

**Cuatro marcas:**

| Marca | Cliente meta | Primer entregable |
|---|---|---|
| vectorinside.com | Marcas y dueños que quieren narrativa propia | Página de casos y postulación a Awwwards |
| syborx.com | Directores de operación y finanzas de empresas medianas, con ABM | Lista de 30 cuentas y caso 4GUARD |
| integritus.mx | Despachos contables y contadores | Demo guiada y plan Freedom |
| lealtix.com | Restaurantes y negocios locales | 5 pilotos en Metepec y Toluca |

ABM significa elegir una lista corta de empresas concretas y hablarles una por una con material hecho para ellas.

**Vector Community como ARM-CRM:** es el tablero del sistema comercial, con tenants piloto Vector Inside, SyborX, IntegritUS y Lealtix, y después SimbiotiK. Ya tiene módulos de leads, pautas, publicaciones, citas y agentes. Falta un módulo de proyectos y tareas; mientras tanto los cronogramas viven en `Zcontext/proyectos/<proyecto>/CRONOGRAMA.md`.

**Criterio de marketing:** narrativa propia, no el patrón de las agencias pyme. Se vende mostrando el valor real; no se engaña ni se presiona.

## 5. Gobierno: quién decide y quién ejecuta

1. Los agentes expertos y los ejecutores alimentan a ORUS.
2. ORUS presenta a Gonzalo opciones, avances, alertas y faltantes.
3. Gonzalo autoriza, siempre; entonces ORUS redacta la instrucción.
4. La instrucción viaja por Muse o por copiar y pegar hacia el ejecutor designado.
5. El ejecutor devuelve resultado y bitácora, y ORUS actualiza el contexto.

Ejecutores: Claude, Gemini en Antigravity y Opus con trimodelo (Opus planea y revisa, Haiku lee, Sonnet escribe). ORUS recomienda cuál y Gonzalo confirma. Hoy el canal es copiar y pegar; Muse entra cuando pase su prueba en el teléfono. El control de la Mac y el envío de tareas a Antigravity están en pausa hasta que Gonzalo indique lo contrario.

## 6. Agentes

| Tipo | Agentes |
|---|---|
| Nueve expertos (asesoran, no programan) | Finanzas, Mercadotecnia, Neuromarketing y Psicología, Ingeniero en Sistemas, Ingeniero en IA, Machine Learning, Cinematografía, Diseño Gráfico, Diseño Industrial |
| Ocho de desarrollo de ORUS | vector-inside, syborx, integritus, lealtix, studios, simbiotik, penguin-mission, orus |

Los expertos están definidos en `Zcontext/agentes/`, uno por archivo.

## 7. Dónde está cada cosa

Rutas locales bajo `~/Antigravity`. El código manda en GitHub.

| Proyecto | Carpeta | Repo y rama |
|---|---|---|
| vectorinside.com | `Vector-Inside-Web3.0` | VectorInside/Vector-Inside-Web3.0, main |
| syborx.com (vigente) | `SyborX 3.0/web-page-syborx-main` | syborx-git/web-page-syborx, main |
| Vector Community | `Vector Inside Community Manager/Vector-Community` y `v-community-backend` | VectorInside/Vector-Community y VectorInside/v-community-backend, main |
| IntegritUS | `Integritus System Web/` | syborx-git/IntegritUS, trabajo real en la pila `pr/nXX` |
| Lealtix | `Lealtix` | 7gutes7/Lealtix-Web-SystemBeta, gonza-web-studio |
| SimbiotiK | `SimbiotiK` | karlozvx25/simbiotik-web, webV5.0 |
| ORUS | `syborx-orus` | VectorInside/SyborX-Orus, feature/orus-programador |
| Phone Control (Muse) | `phone-control` | VectorInside/phone-control, main |
| GeminiBridge | `xDev/mac-remote-ai` | 7gutes7/GeminiBridge, main |

Otras copias de syborx.com y la carpeta `syborx-ai-core` son duplicados viejos: no usarlas.

## 8. Reglas duras

- Todo pasa por Gonzalo.
- Sin push ni repositorios nuevos sin su confirmación.
- Los secretos nunca van en prompts ni en archivos.
- LEVA: cero contacto; no es nodo y ningún agente se conecta a ella.
- Brevemente y 4GUARD están fuera de los agentes de desarrollo de ORUS hasta nuevo aviso.
- Pinturas JM no se muestra en material público; está sin firmar.
- Se responde en español, breve y con soluciones, sin reportes de errores.
- "CyberX" en un dictado significa SyborX.

## 9. Cómo responder a una revisión de avances

Cada consulta al plan es una revisión. Responde cinco puntos, en este orden:

1. Qué se terminó desde la última revisión.
2. Qué va tarde respecto al cronograma.
3. Alertas de seguridad, dinero o bloqueos.
4. Qué falta de parte de Gonzalo.
5. Las siguientes tres tareas propuestas, con ejecutor sugerido, para autorizar.

## 10. Estado al 1 de diciembre de 2026 y próximos pasos

**Fase 0, fundación (1 al 7 de dic):** Zcontext completo con grafo y visor, maestros de los cinco proyectos comerciales (hoy faltan los de vectorinside.com, syborx.com, Vector Community, Lealtix y SimbiotiK) y agentes creados.

**Fase 1, sistema comercial básico (8 al 21 de dic):** oferta y precios por línea, páginas de aterrizaje de las cuatro marcas, tenants piloto cargados en Vector Community y primer lote de contenido.

En paralelo, del 8 al 28 de dic, una sesión aparte rehace el front de Vector Community. Después vienen la captación en enero de 2027, la medición en febrero y SimbiotiK con GeminiBridge desde marzo.

Pendientes de Gonzalo: confirmar precios de IntegritUS y definir los de Lealtix, elegir el dominio del manual de IntegritUS, decidir si `/pinturas-jm/` sigue público en syborx.com, revisar el panel de la invitación de boda, dar el presupuesto mensual real para pauta y confirmar si sigue la pausa de Antigravity.
