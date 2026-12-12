(function () {
      'use strict';

      var PAGE_SIZE = 24;
      var ICON_COPY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
      var ICON_CODE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/><path d="m14 6-4 12"/></svg>';

      var FRAME_CSS =
        'html{color-scheme:light;height:100%;background:transparent}' +
        'html,body{margin:0;padding:0}' +
        'body{height:100%;min-height:100%;box-sizing:border-box;padding:18px;' +
        'display:flex;align-items:center;justify-content:center;background:transparent;' +
        'font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;' +
        '-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent}' +
        '::-webkit-scrollbar{width:0;height:0}html{scrollbar-width:none}' +
        '::selection{background:#f2a7c3;color:#200f1a}' +
        '@media (max-width:480px){body{padding:12px}}';

      var grid = document.getElementById('grid');
      var searchInput = document.getElementById('search');
      var searchClear = document.getElementById('search-clear');
      var resultMeta = document.getElementById('result-meta');
      var emptyState = document.getElementById('empty');
      var emptyMessage = document.getElementById('empty-message');
      var emptyReset = document.getElementById('empty-reset');
      var pager = document.getElementById('pager');
      var pageNumbers = document.getElementById('page-numbers');
      var prevPage = document.getElementById('prev-page');
      var nextPage = document.getElementById('next-page');
      var pageBar = document.getElementById('page-bar');
      var pageStatus = document.getElementById('page-status');
      var prevPageTop = document.getElementById('prev-page-top');
      var nextPageTop = document.getElementById('next-page-top');
      var pills = Array.prototype.slice.call(document.querySelectorAll('[data-filter]'));
      var live = document.getElementById('live');

      var codeDialog = document.getElementById('code-dialog');
      var codeTitle = document.getElementById('code-title');
      var codeSub = document.getElementById('code-sub');
      var codeText = document.getElementById('code-text');
      var codeOpen = document.getElementById('code-open');
      var codeClose = document.getElementById('code-close');
      var codePrev = document.getElementById('code-prev');
      var codeNext = document.getElementById('code-next');
      var codeCopy = document.getElementById('code-copy');

      var numberFormat = new Intl.NumberFormat('en-US');
      var COMPONENTS = [];
      var filtered = [];
      var state = { category: 'all', query: '', page: 1 };
      var observer = null;
      var sourceCache = {};
      var viewerList = [];
      var viewerIndex = -1;
      var viewerToken = 0;
      var pageTimer = 0;

      function num(value) { return numberFormat.format(value); }

      function getSource(path) {
        if (!sourceCache[path]) {
          sourceCache[path] = fetch(path).then(function (response) {
            if (!response.ok) throw new Error('Request failed: ' + response.status);
            return response.text();
          }).catch(function (error) {
            delete sourceCache[path];
            throw error;
          });
        }
        return sourceCache[path];
      }

      function legacyCopy(text) {
        return new Promise(function (resolve, reject) {
          try {
            var area = document.createElement('textarea');
            area.value = text;
            area.setAttribute('readonly', '');
            area.style.position = 'fixed';
            area.style.top = '-1000px';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.focus();
            area.select();
            area.setSelectionRange(0, text.length);
            var ok = document.execCommand('copy');
            area.remove();
            if (ok) resolve();
            else reject(new Error('Copy command failed'));
          } catch (error) {
            reject(error);
          }
        });
      }

      function copyText(text) {
        if (navigator.clipboard && window.isSecureContext) {
          return navigator.clipboard.writeText(text).catch(function () {
            return legacyCopy(text);
          });
        }
        return legacyCopy(text);
      }

      /* ---------- Preview frames ---------- */

      function fitFrame(frame) {
        try {
          var doc = frame.contentDocument;
          if (!doc || !doc.body) return;
          var body = doc.body;
          body.style.zoom = '';
          var root = doc.documentElement;
          var sourceWidth = Math.max(root.scrollWidth, body.scrollWidth);
          var sourceHeight = Math.max(root.scrollHeight, body.scrollHeight);
          var frameWidth = frame.clientWidth;
          var frameHeight = frame.clientHeight;
          if (!frameWidth || !frameHeight || !sourceWidth || !sourceHeight) return;
          var scale = Math.min(1, (frameWidth - 6) / sourceWidth, (frameHeight - 6) / sourceHeight);
          if (scale < 0.97 && scale > 0.25) {
            body.style.zoom = scale.toFixed(3);
          }
        } catch (error) { /* cross-origin or detached frame */ }
      }

      function onFrameLoad(frame) {
        try {
          var doc = frame.contentDocument;
          if (doc) {
            var style = doc.createElement('style');
            style.textContent = FRAME_CSS;
            (doc.head || doc.documentElement).appendChild(style);
          }
        } catch (error) { /* ignore */ }
        frame.classList.add('is-ready');
        var holder = frame.parentNode;
        if (holder) holder.classList.add('is-ready');
        fitFrame(frame);
        window.setTimeout(function () { fitFrame(frame); }, 180);
        window.setTimeout(function () { fitFrame(frame); }, 700);
      }

      function loadFrame(frame) {
        if (frame.dataset.loaded === '1') return;
        frame.dataset.loaded = '1';
        frame.addEventListener('load', function () { onFrameLoad(frame); });
        frame.src = frame.dataset.src;
      }

      function resetObserver() {
        if (observer) observer.disconnect();
        if (!('IntersectionObserver' in window)) {
          observer = {
            observe: function (frame) { loadFrame(frame); },
            unobserve: function () {},
            disconnect: function () {}
          };
          return;
        }
        observer = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              observer.unobserve(entry.target);
              loadFrame(entry.target);
            }
          });
        }, { rootMargin: '420px 0px' });
      }

      /* ---------- Cards ---------- */

      function buildCard(item, globalIndex) {
        var card = document.createElement('article');
        card.className = 'card';
        card.setAttribute('data-category', item.category);

        var preview = document.createElement('div');
        preview.className = 'preview';

        var loading = document.createElement('span');
        loading.className = 'preview-loading';
        loading.setAttribute('aria-hidden', 'true');
        loading.textContent = 'Loading';

        var frame = document.createElement('iframe');
        frame.className = 'preview-frame';
        frame.title = 'Preview of ' + item.name;
        frame.loading = 'lazy';
        frame.setAttribute('sandbox', 'allow-same-origin');
        frame.setAttribute('tabindex', '-1');
        frame.dataset.src = item.path;

        var marker = document.createElement('span');
        marker.className = 'specimen-no';
        marker.setAttribute('aria-hidden', 'true');
        marker.textContent = String(globalIndex + 1).padStart(2, '0');

        preview.appendChild(loading);
        preview.appendChild(frame);
        preview.appendChild(marker);

        var body = document.createElement('div');
        body.className = 'card-body';

        var top = document.createElement('div');
        top.className = 'card-top';

        var name = document.createElement('h3');
        name.className = 'card-name';
        name.textContent = item.name;
        name.title = item.name;

        var category = document.createElement('span');
        category.className = 'card-cat';
        category.textContent = item.category;

        top.appendChild(name);
        top.appendChild(category);

        var actions = document.createElement('div');
        actions.className = 'card-actions';

        var copyButton = document.createElement('button');
        copyButton.type = 'button';
        copyButton.className = 'oscar-copy';
        copyButton.setAttribute('aria-label', 'Copy ' + item.name + ' code');
        copyButton.innerHTML =
          '<span data-text-end="Copied!" data-text-initial="Copy to clipboard" data-text-failed="Copy failed" class="oscar-copy-tooltip"></span>' +
          '<span>' +
            '<svg xml:space="preserve" style="enable-background:new 0 0 512 512" viewBox="0 0 6.35 6.35" y="0" x="0" height="20" width="20" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" xmlns="http://www.w3.org/2000/svg" class="oscar-copy-clipboard">' +
              '<g><path fill="currentColor" d="M2.43.265c-.3 0-.548.236-.573.53h-.328a.74.74 0 0 0-.735.734v3.822a.74.74 0 0 0 .735.734H4.82a.74.74 0 0 0 .735-.734V1.529a.74.74 0 0 0-.735-.735h-.328a.58.58 0 0 0-.573-.53zm0 .529h1.49c.032 0 .049.017.049.049v.431c0 .032-.017.049-.049.049H2.43c-.032 0-.05-.017-.05-.049V.843c0-.032.018-.05.05-.05zm-.901.53h.328c.026.292.274.528.573.528h1.49a.58.58 0 0 0 .573-.529h.328a.2.2 0 0 1 .206.206v3.822a.2.2 0 0 1-.206.205H1.53a.2.2 0 0 1-.206-.205V1.529a.2.2 0 0 1 .206-.206z"></path></g>' +
            '</svg>' +
            '<svg xml:space="preserve" style="enable-background:new 0 0 512 512" viewBox="0 0 24 24" y="0" x="0" height="18" width="18" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" xmlns="http://www.w3.org/2000/svg" class="oscar-copy-checkmark">' +
              '<g><path data-original="#000000" fill="currentColor" d="M9.707 19.121a.997.997 0 0 1-1.414 0l-5.646-5.647a1.5 1.5 0 0 1 0-2.121l.707-.707a1.5 1.5 0 0 1 2.121 0L9 14.171l9.525-9.525a1.5 1.5 0 0 1 2.121 0l.707.707a1.5 1.5 0 0 1 0 2.121z"></path></g>' +
            '</svg>' +
          '</span>';

        var codeButton = document.createElement('button');
        codeButton.type = 'button';
        codeButton.className = 'card-action';
        codeButton.setAttribute('aria-label', 'View code for ' + item.name);
        codeButton.innerHTML = ICON_CODE + '<span class="action-label">Code</span>';

        copyButton.addEventListener('click', function () { copyComponent(item, copyButton); });
        codeButton.addEventListener('click', function () { openCodeByPath(item.path); });

        actions.appendChild(copyButton);
        actions.appendChild(codeButton);
        body.appendChild(top);
        body.appendChild(actions);

        card.appendChild(preview);
        card.appendChild(body);

        observer.observe(frame);
        return card;
      }

      function copyComponent(item, button) {
        if (button.dataset.busy === '1') return;
        button.dataset.busy = '1';
        var label = button.querySelector('.action-label');
        getSource(item.path).then(function (source) {
          return copyText(source).then(function () {
            button.classList.remove('is-failed');
            button.classList.add('is-copied');
            if (label) label.textContent = 'Copied';
            live.textContent = 'Copied ' + item.name + ' code to the clipboard.';
            window.setTimeout(function () {
              button.classList.remove('is-copied');
              if (label) label.textContent = 'Copy';
              button.dataset.busy = '';
              live.textContent = '';
            }, 1800);
          });
        }).catch(function () {
          button.classList.remove('is-copied');
          button.classList.add('is-failed');
          if (label) label.textContent = 'Copy failed';
          live.textContent = 'Copy failed. Open the source file to copy ' + item.name + ' manually.';
          window.setTimeout(function () {
            button.classList.remove('is-failed');
            if (label) label.textContent = 'Copy';
            button.dataset.busy = '';
          }, 2200);
        });
      }

      /* ---------- Filtering & paging ---------- */

      function getFiltered() {
        var query = state.query.trim().toLowerCase();
        return COMPONENTS.filter(function (item) {
          if (state.category !== 'all' && item.category !== state.category) return false;
          if (!query) return true;
          return (item.name + ' ' + item.category + ' ' + item.path).toLowerCase().indexOf(query) !== -1;
        });
      }

      function pageList(current, total) {
        if (total <= 7) {
          var all = [];
          for (var i = 1; i <= total; i += 1) all.push(i);
          return all;
        }
        var out = [1];
        var start = Math.max(2, current - 2);
        var end = Math.min(total - 1, current + 2);
        if (start > 2) out.push('gap-start');
        for (var p = start; p <= end; p += 1) out.push(p);
        if (end < total - 1) out.push('gap-end');
        out.push(total);
        return out;
      }

      function renderPager(totalPages) {
        if (totalPages <= 1) {
          pager.hidden = true;
          pageBar.hidden = true;
          pageNumbers.innerHTML = '';
          return;
        }
        pager.hidden = false;
        pageBar.hidden = false;
        pageStatus.textContent = 'Page ' + num(state.page) + ' of ' + num(totalPages);
        prevPage.disabled = state.page <= 1;
        nextPage.disabled = state.page >= totalPages;
        prevPageTop.disabled = state.page <= 1;
        nextPageTop.disabled = state.page >= totalPages;
        pageNumbers.innerHTML = '';

        pageList(state.page, totalPages).forEach(function (value) {
          if (typeof value === 'string') {
            var gap = document.createElement('span');
            gap.className = 'page-gap';
            gap.textContent = '…';
            pageNumbers.appendChild(gap);
            return;
          }
          var button = document.createElement('button');
          button.type = 'button';
          button.className = 'page-num';
          button.textContent = value;
          button.setAttribute('aria-label', 'Page ' + value);
          if (value === state.page) button.setAttribute('aria-current', 'page');
          button.addEventListener('click', function () {
            if (state.page === value) return;
            state.page = value;
            render({ scroll: true });
          });
          pageNumbers.appendChild(button);
        });
      }

      function syncURL() {
        var params = new URLSearchParams();
        if (state.category !== 'all') params.set('category', state.category);
        if (state.query.trim()) params.set('q', state.query.trim());
        if (state.page > 1) params.set('page', String(state.page));
        var query = params.toString();
        try {
          history.replaceState(null, '', window.location.pathname + (query ? '?' + query : ''));
        } catch (error) { /* ignore */ }
      }

      function applyPressed() {
        pills.forEach(function (pill) {
          pill.setAttribute('aria-pressed', pill.getAttribute('data-filter') === state.category ? 'true' : 'false');
        });
      }

      function render(options) {
        options = options || {};
        filtered = getFiltered();
        var totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
        if (state.page > totalPages) state.page = totalPages;
        if (state.page < 1) state.page = 1;

        var start = (state.page - 1) * PAGE_SIZE;
        var slice = filtered.slice(start, start + PAGE_SIZE);

        resetObserver();
        grid.innerHTML = '';
        var fragment = document.createDocumentFragment();
        slice.forEach(function (item, index) {
          fragment.appendChild(buildCard(item, start + index));
        });
        grid.appendChild(fragment);

        emptyState.classList.toggle('is-visible', filtered.length === 0);
        if (filtered.length === 0) {
          var query = state.query.trim();
          emptyMessage.textContent = query
            ? 'No components match “' + query + '”.'
            : 'No components in this category.';
        }

        resultMeta.textContent = filtered.length
          ? 'Showing ' + num(start + 1) + '–' + num(start + slice.length) + ' of ' + num(filtered.length)
          : 'No components found';

        renderPager(totalPages);
        syncURL();

        if (options.scroll) {
          document.getElementById('components').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }

      function resetFilters() {
        state.category = 'all';
        state.query = '';
        state.page = 1;
        searchInput.value = '';
        applyPressed();
        render();
        searchInput.focus();
      }

      /* ---------- Code viewer ---------- */

      function setDialogLocked(locked) {
        document.body.classList.toggle('dialog-open', locked);
      }

      function renderViewer() {
        if (viewerIndex < 0 || viewerIndex >= viewerList.length) return;
        var item = viewerList[viewerIndex];
        codeTitle.textContent = item.name;
        codeSub.textContent = item.category + ' · ' + num(viewerIndex + 1) + ' of ' + num(viewerList.length);
        codeOpen.href = item.path;
        codeText.value = 'Loading source…';
        codeText.setAttribute('aria-busy', 'true');
        codeCopy.disabled = true;
        codeCopy.dataset.busy = '';
        codeCopy.classList.remove('is-copied', 'is-failed');
        codePrev.disabled = viewerIndex <= 0;
        codeNext.disabled = viewerIndex >= viewerList.length - 1;

        var token = ++viewerToken;
        getSource(item.path).then(function (source) {
          if (token !== viewerToken) return;
          codeText.value = source;
          codeText.removeAttribute('aria-busy');
          codeCopy.disabled = false;
        }).catch(function () {
          if (token !== viewerToken) return;
          codeText.value = 'Source unavailable. Use “Open file” to view this component directly.';
          codeText.removeAttribute('aria-busy');
        });
      }

      function openCode(index) {
        if (index < 0 || index >= filtered.length) return;
        viewerList = filtered.slice();
        viewerIndex = index;
        renderViewer();
        if (typeof codeDialog.showModal === 'function') {
          if (!codeDialog.open) codeDialog.showModal();
        } else {
          codeDialog.setAttribute('open', '');
        }
        setDialogLocked(true);
      }

      function openCodeByPath(path) {
        var index = filtered.findIndex(function (item) { return item.path === path; });
        openCode(index);
      }

      function stepViewer(delta) {
        var next = viewerIndex + delta;
        if (next < 0 || next >= viewerList.length) return;
        viewerIndex = next;
        renderViewer();
      }

      function closeDialog() {
        if (typeof codeDialog.close === 'function' && codeDialog.open) {
          codeDialog.close();
        } else {
          codeDialog.removeAttribute('open');
          setDialogLocked(false);
        }
      }

      /* ---------- Events ---------- */

      prevPage.addEventListener('click', function () {
        if (state.page <= 1) return;
        state.page -= 1;
        render({ scroll: true });
      });

      nextPage.addEventListener('click', function () {
        var totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
        if (state.page >= totalPages) return;
        state.page += 1;
        render({ scroll: true });
      });

      prevPageTop.addEventListener('click', function () {
        if (state.page <= 1) return;
        state.page -= 1;
        render({ scroll: true });
      });

      nextPageTop.addEventListener('click', function () {
        var totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
        if (state.page >= totalPages) return;
        state.page += 1;
        render({ scroll: true });
      });

      pills.forEach(function (pill) {
        pill.addEventListener('click', function () {
          var next = pill.getAttribute('data-filter');
          if (state.category === next) return;
          state.category = next;
          state.page = 1;
          applyPressed();
          render({ scroll: true });
        });
      });

      searchInput.addEventListener('input', function () {
        window.clearTimeout(pageTimer);
        pageTimer = window.setTimeout(function () {
          state.query = searchInput.value;
          state.page = 1;
          render();
        }, 160);
      });

      searchClear.addEventListener('click', function () {
        searchInput.value = '';
        state.query = '';
        state.page = 1;
        render();
        searchInput.focus();
      });

      emptyReset.addEventListener('click', resetFilters);

      codeClose.addEventListener('click', closeDialog);
      codeDialog.addEventListener('close', function () { setDialogLocked(false); });
      codeDialog.addEventListener('cancel', function () { setDialogLocked(false); });
      codeDialog.addEventListener('click', function (event) {
        if (event.target === codeDialog) closeDialog();
      });

      codePrev.addEventListener('click', function () { stepViewer(-1); });
      codeNext.addEventListener('click', function () { stepViewer(1); });

      codeCopy.addEventListener('click', function () {
        if (codeCopy.disabled || codeCopy.dataset.busy === '1') return;
        codeCopy.dataset.busy = '1';
        copyText(codeText.value).then(function () {
          codeCopy.classList.remove('is-failed');
          codeCopy.classList.add('is-copied');
          live.textContent = 'Copied ' + codeTitle.textContent + ' code to the clipboard.';
          window.setTimeout(function () {
            codeCopy.classList.remove('is-copied');
            codeCopy.dataset.busy = '';
          }, 1800);
        }).catch(function () {
          codeCopy.classList.remove('is-copied');
          codeCopy.classList.add('is-failed');
          window.setTimeout(function () {
            codeCopy.classList.remove('is-failed');
            codeCopy.dataset.busy = '';
          }, 1800);
        });
      });

      document.addEventListener('keydown', function (event) {
        if (codeDialog.open) {
          var target = event.target;
          var tag = target ? target.tagName : '';
          if (tag === 'TEXTAREA' || tag === 'INPUT' || (target && target.isContentEditable)) return;
          if (event.key === 'ArrowLeft') { event.preventDefault(); stepViewer(-1); }
          if (event.key === 'ArrowRight') { event.preventDefault(); stepViewer(1); }
          return;
        }
        if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
        var active = document.activeElement;
        var tag = active ? active.tagName : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (active && active.isContentEditable)) return;
        event.preventDefault();
        searchInput.focus();
        searchInput.select();
      });

      /* ---------- Boot ---------- */

      function parseURL() {
        var params = new URLSearchParams(window.location.search);
        var category = params.get('category');
        if (category) {
          var valid = category === 'all' || COMPONENTS.some(function (item) { return item.category === category; });
          if (valid) state.category = category;
        }
        var query = params.get('q');
        if (query) {
          state.query = query;
          searchInput.value = query;
        }
        var page = parseInt(params.get('page'), 10);
        if (page > 0) state.page = page;
      }

      function initPills() {
        var counts = { all: COMPONENTS.length };
        COMPONENTS.forEach(function (item) {
          counts[item.category] = (counts[item.category] || 0) + 1;
        });
        pills.forEach(function (pill) {
          var key = pill.getAttribute('data-filter');
          var count = pill.querySelector('.pill-count');
          if (count && counts[key] != null) count.textContent = num(counts[key]);
        });
      }

      fetch('components.json').then(function (response) {
        if (!response.ok) throw new Error('Request failed: ' + response.status);
        return response.json();
      }).then(function (list) {
        COMPONENTS = list;
        initPills();
        parseURL();
        applyPressed();
        resetObserver();
        render();

        if (window.location.protocol === 'file:') {
          document.getElementById('protocol-note').hidden = false;
        }
      }).catch(function () {
        grid.innerHTML = '<p class="load-error">Could not load the component index. Serve this folder over HTTP — for example <code>python3 -m http.server</code> — and reload the page.</p>';
        resultMeta.textContent = 'Collection unavailable';
      });
    })();
