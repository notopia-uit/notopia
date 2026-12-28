import{Tt as e,at as t,et as n,rt as r,t as i}from"./chunks/framework.DJjW6hRA.js";var a=JSON.parse(`{"title":"AI service class diagram","description":"","frontmatter":{"order":2,"authorship":["ai"]},"headers":[],"relativePath":"services/ai/domain.md","filePath":"services/ai/domain.md"}`),o={name:`services/ai/domain.md`};function s(i,a,o,s,c,l){return e(),r(`div`,{"data-pagefind-body":!0,"data-pagefind-meta":`date:1798455931000`},[...a[0]||=[t(`<h1 id="ai-service-class-diagram" tabindex="-1">AI service class diagram <a class="header-anchor" href="#ai-service-class-diagram" aria-label="Permalink to “AI service class diagram”">​</a></h1><p>This diagram shows selected classes, methods and relationships from <code>apps/ai</code>; it is not an exhaustive representation. <code>AiController</code> delegates to <code>AiService</code>, which coordinates authorization, usage, search and assistant tasks. Session and run services use TypeORM <code>DataSource</code> and <code>EntityManager</code> directly, without a separate repository class.</p><p>Entity relationships represent database foreign keys, not necessarily TypeORM relation properties. A message belongs to a run in the same session.</p>`,3),n(`figure`,{class:`vpd-diagram vpd-diagram--plantuml`,onclick:`
        const figure = this;
        const isFullscreen = figure.classList.contains('vpd-diagram--fullscreen');

        document.querySelectorAll('.vpd-diagram').forEach(diagram => {
          diagram.classList.remove('vpd-diagram--fullscreen');
        });

        if (!isFullscreen) {
          figure.classList.add('vpd-diagram--fullscreen');
        }
      `},[n(`img`,{src:`/notopia/diagrams/plantuml-class-diagram-ai-c73161a6232acd7e10965b5979af2f12.svg`,alt:`plantuml Diagram`,class:`vpd-diagram-image`})],-1)]])}var c=i(o,[[`render`,s]]);export{a as __pageData,c as default};