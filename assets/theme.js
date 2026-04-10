/**
 * Tema Prime — theme.js
 * Modern vanilla JS with Web Components. No jQuery, no bundle bloat.
 * Features:
 * - <cart-drawer> Web Component
 * - <product-form> Web Component for variant selection + AJAX add to cart
 * - Header functionality (Sticky, Mobile menu, Predictive search)
 */

window.TemaPrime = {
  moneyFormat: '${{amount}}',
  routes: {
    cart_add_url: '/cart/add.js',
    cart_change_url: '/cart/change.js',
    cart_update_url: '/cart/update.js',
    cart_url: '/cart.js',
    predictive_search_url: '/search/suggest.json'
  }
};

/**
 * Utility: Format money
 */
function formatMoney(cents, format) {
  if (typeof cents == 'string') { cents = cents.replace('.', ''); }
  var value = '';
  var placeholderRegex = /\{\{\s*(\w+)\s*\}\}/;
  var formatString = (format || window.TemaPrime.moneyFormat);

  function defaultOption(opt, def) {
     return (typeof opt == 'undefined' ? def : opt);
  }

  function formatWithDelimiters(number, precision, thousands, decimal) {
    precision = defaultOption(precision, 2);
    thousands = defaultOption(thousands, ',');
    decimal   = defaultOption(decimal, '.');

    if (isNaN(number) || number == null) { return 0; }

    number = (number / 100.0).toFixed(precision);

    var parts   = number.split('.'),
        dollars = parts[0].replace(/(\d)(?=(\d\d\d)+(?!\d))/g, '$1' + thousands),
        cents   = parts[1] ? (decimal + parts[1]) : '';

    return dollars + cents;
  }

  switch(formatString.match(placeholderRegex)[1]) {
    case 'amount':
      value = formatWithDelimiters(cents, 2);
      break;
    case 'amount_no_decimals':
      value = formatWithDelimiters(cents, 0);
      break;
    case 'amount_with_comma_separator':
      value = formatWithDelimiters(cents, 2, '.', ',');
      break;
    case 'amount_no_decimals_with_comma_separator':
      value = formatWithDelimiters(cents, 0, '.', ',');
      break;
  }

  return formatString.replace(placeholderRegex, value);
}

/**
 * Component: Cart Drawer
 */
class CartDrawer extends HTMLElement {
  constructor() {
    super();
    this.drawer = this.querySelector('#cart-drawer');
    this.overlay = document.getElementById('cart-overlay');
    this.closeBtn = this.querySelector('[data-action="close"]');

    this.bindEvents();
  }

  bindEvents() {
    if (this.closeBtn) this.closeBtn.addEventListener('click', this.close.bind(this));
    if (this.overlay) this.overlay.addEventListener('click', this.close.bind(this));

    document.addEventListener('cart:updated', this.onCartUpdated.bind(this));
    document.addEventListener('cart:open', this.open.bind(this));

    // Handle qty and remove buttons inside drawer
    this.addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (!target) return;

      e.preventDefault();
      const action = target.dataset.action;
      const line = target.dataset.line;
      if (!line) return;

      const input = this.querySelector(`input[data-line="${line}"]`);
      if (!input && action !== 'remove') return;

      let qty = input ? parseInt(input.value) : 0;

      if (action === 'plus') qty++;
      if (action === 'minus') qty--;
      if (action === 'remove') qty = 0;

      this.updateQuantity(line, qty);
    });

    // Handle direct input change
    this.addEventListener('change', (e) => {
      if (e.target.matches('.qty-input__field')) {
        this.updateQuantity(e.target.dataset.line, parseInt(e.target.value));
      }
    });

    // Header cart toggle
    const headerCartBtn = document.getElementById('cart-toggle');
    if (headerCartBtn) {
      headerCartBtn.addEventListener('click', (e) => {
        e.preventDefault();
        this.open();
      });
    }
  }

  open() {
    if (!this.drawer) return;
    this.drawer.hidden = false;
    this.overlay.classList.add('is-open');
    this.overlay.hidden = false;
    // trigger reflow
    void this.drawer.offsetWidth;
    this.drawer.classList.add('is-open');
    document.body.style.overflow = 'hidden';
  }

  close() {
    if (!this.drawer) return;
    this.drawer.classList.remove('is-open');
    this.overlay.classList.remove('is-open');
    document.body.style.overflow = '';
    
    // allow transition to finish
    setTimeout(() => {
      this.drawer.hidden = true;
      this.overlay.hidden = true;
    }, 400); // match transition ease-slow in CSS
  }

  updateQuantity(line, quantity) {
    this.drawer.classList.add('is-loading');

    fetch(window.TemaPrime.routes.cart_change_url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({
        line: line,
        quantity: quantity
      })
    })
    .then(response => response.json())
    .then(cart => {
      // Dispatch event to re-render drawer via section rendering API
      document.dispatchEvent(new CustomEvent('cart:updated', { detail: { cart } }));
    })
    .catch(error => console.error('Error updating cart:', error))
    .finally(() => {
      this.drawer.classList.remove('is-loading');
    });
  }

  onCartUpdated() {
    // Re-fetch only the cart drawer section markup
    fetch(`?section_id=${this.dataset.sectionId}`)
      .then(res => res.text())
      .then(html => {
        // Create an inactive DOM element to extract the new HTML
        const newDoc = new DOMParser().parseFromString(html, 'text/html');
        const newDrawer = newDoc.querySelector('cart-drawer');
        if (newDrawer) {
          this.innerHTML = newDrawer.innerHTML;
        }

        // Update header count if necessary
        fetch(window.TemaPrime.routes.cart_url)
          .then(res => res.json())
          .then(cart => {
             const cartCount = document.getElementById('cart-count');
             const cartToggle = document.getElementById('cart-toggle');
             if (cartCount) {
               cartCount.textContent = cart.item_count;
               cartCount.hidden = cart.item_count === 0;
             } else if (cart.item_count > 0 && cartToggle) {
                const countBadge = document.createElement('span');
                countBadge.className = 'cart-count';
                countBadge.id = 'cart-count';
                countBadge.textContent = cart.item_count;
                cartToggle.appendChild(countBadge);
             }
          });
      })
      .catch(e => console.error('Error refreshing cart HTML:', e));
  }
}
customElements.define('cart-drawer', CartDrawer);

/**
 * Component: Product Form
 */
class ProductForm extends HTMLElement {
  constructor() {
    super();
    this.form = this.querySelector('form');
    this.submitBtn = this.querySelector('[name="add"]');
    this.submitText = this.querySelector('[data-atc-text]');
    this.loader = this.querySelector('[data-atc-loader]');
    this.errorMsg = this.querySelector('[data-form-error]');
    this.variantIdInput = this.querySelector('[name="id"]');
    
    // Store JSON data
    const scriptTag = document.getElementById(`ProductData-${this.closest('[data-section-id]').dataset.sectionId}`);
    if (scriptTag) {
      this.variants = JSON.parse(scriptTag.textContent);
    }

    this.bindEvents();
  }

  bindEvents() {
    if (!this.form) return;

    // Handle variant change
    this.addEventListener('change', (e) => {
      if (e.target.matches('input[type="radio"]')) {
        this.onVariantChange();
      }
    });

    // Handle qty adjusters
    this.qtyInput = this.querySelector('input[name="quantity"]');
    this.qtyMinus = this.querySelector('[data-qty-minus]');
    this.qtyPlus = this.querySelector('[data-qty-plus]');

    if (this.qtyMinus && this.qtyInput) {
      this.qtyMinus.addEventListener('click', () => {
        let val = parseInt(this.qtyInput.value) || 1;
        if (val > 1) this.qtyInput.value = val - 1;
      });
    }

    if (this.qtyPlus && this.qtyInput) {
      this.qtyPlus.addEventListener('click', () => {
        let val = parseInt(this.qtyInput.value) || 1;
        this.qtyInput.value = val + 1;
      });
    }

    // Intercept form submit
    this.form.addEventListener('submit', this.onSubmit.bind(this));
  }

  onVariantChange() {
    // Collect selected options
    const fieldsets = Array.from(this.querySelectorAll('.variant-wrapper'));
    const selectedOptions = fieldsets.map(fieldset => {
      const checked = fieldset.querySelector('input:checked');
      return checked ? checked.value : null;
    });

    // Find requested variant
    const currentVariant = this.variants.find(variant => {
      // variant.options is an array of values
      return !variant.options.map((os, i) => os === selectedOptions[i]).includes(false);
    });

    if (currentVariant) {
      this.variantIdInput.value = currentVariant.id;
      this.updateURL(currentVariant);
      this.updateProductInfo(currentVariant);
    } else {
      // Variant doesn't exist
      if (this.submitBtn) {
        this.submitBtn.disabled = true;
        this.submitText.textContent = 'Indisponível';
      }
    }
  }

  updateURL(variant) {
    if (!variant) return;
    window.history.replaceState({ }, '', `${window.location.pathname}?variant=${variant.id}`);
  }

  updateProductInfo(variant) {
    if (!this.submitBtn) return;

    if (variant.available) {
      this.submitBtn.disabled = false;
      this.submitText.textContent = 'Comprar Agora';
    } else {
      this.submitBtn.disabled = true;
      this.submitText.textContent = 'Esgotado';
    }

    // Change URL/Image could be added here
  }

  onSubmit(e) {
    e.preventDefault();
    if (this.submitBtn.disabled) return;

    this.submitBtn.classList.add('btn--loading');
    this.submitBtn.disabled = true;
    this.submitText.classList.add('hidden');
    this.loader.classList.remove('hidden');
    this.errorMsg.style.display = 'none';

    const formData = new FormData(this.form);

    fetch(window.TemaPrime.routes.cart_add_url, {
      method: 'POST',
      body: formData,
      headers: {
        'Accept': 'application/javascript'
      }
    })
    .then(response => {
      if (!response.ok) {
        return response.json().then(errorData => {
           throw new Error(errorData.description || 'Erro ao adicionar. tente novamente.');
        });
      }
      return response.json();
    })
    .then(item => {
      // Re-fetch cart and open drawer
      document.dispatchEvent(new CustomEvent('cart:updated'));
      document.dispatchEvent(new CustomEvent('cart:open'));
    })
    .catch(error => {
      this.errorMsg.textContent = error.message;
      this.errorMsg.style.display = 'block';
    })
    .finally(() => {
      this.submitBtn.classList.remove('btn--loading');
      this.submitBtn.disabled = false;
      this.submitText.classList.remove('hidden');
      this.loader.classList.add('hidden');
    });
  }
}
customElements.define('product-form', ProductForm);


/**
 * Header interactions
 */
document.addEventListener('DOMContentLoaded', () => {
  // Mobile Menu Drawer
  const mobileMenuBtn = document.getElementById('mobile-menu-toggle');
  const mobileMenu = document.getElementById('mobile-menu');
  const mobileMenuCloseBtn = document.getElementById('mobile-menu-close');
  const mobileMenuOverlay = document.getElementById('mobile-menu-overlay');

  if (mobileMenuBtn && mobileMenu && mobileMenuCloseBtn) {
    const openMenu = () => {
      mobileMenu.hidden = false;
      // trigger reflow
      void mobileMenu.offsetWidth;
      mobileMenu.classList.add('is-open');
      document.body.style.overflow = 'hidden';
    };

    const closeMenu = () => {
      mobileMenu.classList.remove('is-open');
      document.body.style.overflow = '';
      setTimeout(() => mobileMenu.hidden = true, 300);
    };

    mobileMenuBtn.addEventListener('click', openMenu);
    mobileMenuCloseBtn.addEventListener('click', closeMenu);
    if(mobileMenuOverlay) mobileMenuOverlay.addEventListener('click', closeMenu);
  }

  // Predictive Search overlay
  const searchToggle = document.getElementById('search-toggle');
  const searchOverlay = document.getElementById('search-overlay');
  const searchClose = document.getElementById('search-close');
  const searchInput = document.getElementById('search-input-main');

  if (searchToggle && searchOverlay && searchClose) {
    const openSearch = () => {
      searchOverlay.hidden = false;
      void searchOverlay.offsetWidth;
      searchOverlay.classList.add('is-open');
      if (searchInput) setTimeout(() => searchInput.focus(), 100);
    };

    const closeSearch = () => {
      searchOverlay.classList.remove('is-open');
      setTimeout(() => searchOverlay.hidden = true, 300);
    };

    searchToggle.addEventListener('click', openSearch);
    searchClose.addEventListener('click', closeSearch);
  }
});
