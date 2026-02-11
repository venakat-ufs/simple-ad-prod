document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('lead-form');
  const submitBtn = document.getElementById('submit-btn');
  const errorBanner = document.getElementById('error-banner');
  const successCard = document.getElementById('success-card');
  const formCard = document.getElementById('form-card');
  const streetField = document.getElementById('streetAddress');
  const zipField = document.getElementById('zipCode');
  const cityField = document.getElementById('city');
  const stateField = document.getElementById('state');

  let geoLookupTimer = null;
  let lastGeoLookupKey = '';
  let autocomplete = null;

  // Initialize Google Places Autocomplete
  async function initGooglePlaces() {
    try {
      const response = await fetch('/api/maps-config');
      const { apiKey } = await response.json();
      if (!apiKey) return;

      const script = document.createElement('script');
      script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places&callback=initAutocomplete`;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    } catch (error) {
      console.error('Failed to load Google Maps:', error);
    }
  }

  window.initAutocomplete = function () {
    if (!streetField) return;

    autocomplete = new google.maps.places.Autocomplete(streetField, {
      types: ['address'],
      componentRestrictions: { country: 'us' },
      fields: ['address_components', 'formatted_address']
    });

    autocomplete.addListener('place_changed', () => {
      const place = autocomplete.getPlace();
      if (!place.address_components) return;

      let streetNumber = '';
      let route = '';
      let city = '';
      let state = '';
      let zip = '';
      let zipSuffix = '';

      place.address_components.forEach((component) => {
        const types = component.types;
        if (types.includes('street_number')) streetNumber = component.long_name;
        if (types.includes('route')) route = component.long_name;
        if (types.includes('locality')) city = component.long_name;
        if (!city && types.includes('sublocality_level_1')) city = component.long_name;
        if (!city && types.includes('administrative_area_level_2')) city = component.long_name;
        if (!city && types.includes('neighborhood')) city = component.long_name;
        if (types.includes('administrative_area_level_1')) state = component.short_name;
        if (types.includes('postal_code')) zip = component.long_name;
        if (types.includes('postal_code_suffix')) zipSuffix = component.long_name;
      });

      const fullZip = zipSuffix ? `${zip}-${zipSuffix}` : zip;
      const fullStreet = [streetNumber, route].filter(Boolean).join(' ');
      streetField.value = fullStreet;

      if (cityField && city) {
        cityField.value = city;
        cityField.dataset.autofill = 'true';
      }
      if (stateField && state) {
        stateField.value = state;
        stateField.dataset.autofill = 'true';
      }
      if (zipField && fullZip) {
        zipField.value = fullZip;
        zipField.dataset.autofill = 'true';
      }

      // Fallback: if ZIP is missing, use AI to look it up
      if (!fullZip && fullStreet && city && state) {
        if (zipField) {
          zipField.placeholder = 'Looking up ZIP...';
        }
        fetch('/api/lookup-zipcode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ street: fullStreet, city, state })
        })
          .then((res) => res.json())
          .then((result) => {
            if (result?.success && result.zipCode && zipField) {
              zipField.value = result.zipCode;
              zipField.dataset.autofill = 'true';
              zipField.placeholder = 'ZIP code';
            } else if (zipField) {
              zipField.placeholder = 'Enter ZIP code';
            }
          })
          .catch(() => {
            if (zipField) zipField.placeholder = 'Enter ZIP code';
          });
      }
    });
  };

  initGooglePlaces();

  // Geolocation - Use My Location button
  const locationBtn = document.getElementById('use-location-btn');
  if (locationBtn) {
    locationBtn.addEventListener('click', handleUseLocation);
  }

  async function handleUseLocation() {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser.');
      return;
    }

    const btn = locationBtn;
    const originalText = btn.querySelector('.location-text').textContent;
    btn.disabled = true;
    btn.querySelector('.location-text').textContent = 'Getting location...';

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        try {
          const response = await fetch('/api/reverse-geocode', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lat: latitude, lng: longitude })
          });
          const data = await response.json();

          if (data.success) {
            if (data.city && cityField) {
              cityField.value = data.city;
              cityField.dataset.autofill = 'true';
            }
            if (data.state && stateField) {
              stateField.value = data.state;
              stateField.dataset.autofill = 'true';
            }
            if (data.zip && zipField) {
              zipField.value = data.zip;
              zipField.dataset.autofill = 'true';
            }
            btn.querySelector('.location-text').textContent = 'Location found!';
            setTimeout(() => {
              btn.querySelector('.location-text').textContent = originalText;
            }, 2000);
          } else {
            btn.querySelector('.location-text').textContent = 'Location not found';
            setTimeout(() => {
              btn.querySelector('.location-text').textContent = originalText;
            }, 2000);
          }
        } catch (err) {
          console.error('Reverse geocode error:', err);
          btn.querySelector('.location-text').textContent = 'Failed to get location';
          setTimeout(() => {
            btn.querySelector('.location-text').textContent = originalText;
          }, 2000);
        }
        btn.disabled = false;
      },
      (error) => {
        console.error('Geolocation error:', error);
        let msg = 'Location access denied';
        if (error.code === 2) msg = 'Location unavailable';
        if (error.code === 3) msg = 'Location timed out';
        btn.querySelector('.location-text').textContent = msg;
        setTimeout(() => {
          btn.querySelector('.location-text').textContent = originalText;
        }, 2000);
        btn.disabled = false;
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  }

  // Occupancy toggle logic
  const occupancyBtns = Array.from(document.querySelectorAll('.occupancy-btn'));
  const occupancyInput = document.getElementById('occupancyStatus');
  const vacantDetails = document.getElementById('vacant-details');
  const occupiedDetails = document.getElementById('occupied-details');
  const entryChips = Array.from(document.querySelectorAll('.entry-chip'));
  const entryMethodField = document.getElementById('entryMethod');

  occupancyBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const value = btn.dataset.value;
      occupancyBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (occupancyInput) occupancyInput.value = value;

      if (value === 'vacant') {
        vacantDetails?.classList.remove('hidden');
        occupiedDetails?.classList.add('hidden');
      } else if (value === 'occupied') {
        vacantDetails?.classList.add('hidden');
        occupiedDetails?.classList.remove('hidden');
      }
    });
  });

  entryChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      entryChips.forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      const entryType = chip.dataset.entry;
      if (entryMethodField) {
        const currentVal = entryMethodField.value.trim();
        if (entryType === 'Lockbox') {
          entryMethodField.placeholder = 'Enter lockbox code (e.g., 1234)';
          if (!currentVal) entryMethodField.value = 'Lockbox code: ';
        } else if (entryType === 'Key under mat') {
          entryMethodField.placeholder = 'Describe key location';
          if (!currentVal) entryMethodField.value = 'Key location: ';
        } else if (entryType === 'Code entry') {
          entryMethodField.placeholder = 'Enter door/gate code';
          if (!currentVal) entryMethodField.value = 'Entry code: ';
        } else {
          entryMethodField.placeholder = 'Describe how to enter the property...';
          entryMethodField.value = '';
        }
        entryMethodField.focus();
      }
    });
  });

  // ZIP code geocode lookup
  if (zipField) {
    zipField.addEventListener('input', () => {
      delete zipField.dataset.autofill;
      scheduleGeoLookup();
    });
    zipField.addEventListener('blur', () => {
      if (zipField.value.trim()) {
        lookupLocation();
      }
    });
  }

  if (streetField) {
    streetField.addEventListener('blur', () => {
      if (zipField && zipField.value.trim()) {
        lookupLocation();
      }
    });
  }

  [cityField, stateField].forEach((field) => {
    if (!field) return;
    field.addEventListener('input', () => {
      delete field.dataset.autofill;
    });
  });

  function scheduleGeoLookup() {
    if (!zipField) return;
    const zip = zipField.value.trim();
    if (!zip) {
      clearLocationAutofill();
      lastGeoLookupKey = '';
      return;
    }
    if (geoLookupTimer) clearTimeout(geoLookupTimer);
    geoLookupTimer = setTimeout(() => {
      lookupLocation();
    }, 600);
  }

  async function lookupLocation() {
    if (!zipField) return;
    const zip = zipField.value.trim();
    if (!zip) return;
    const street = streetField ? streetField.value.trim() : '';
    const city = cityField ? cityField.value.trim() : '';
    const state = stateField ? stateField.value.trim() : '';
    const lookupKey = `${zip}|${street}`;
    if (lookupKey === lastGeoLookupKey) return;
    lastGeoLookupKey = lookupKey;

    try {
      const response = await fetch('/api/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zip, street, city, state })
      });
      if (!response.ok) {
        throw new Error('Geocode failed');
      }
      const result = await response.json();
      if (!result?.success) return;
      applyLocationAutofill(result);
    } catch (error) {
      // Ignore lookup failures
    }
  }

  function applyLocationAutofill(result) {
    setAutofillValue(cityField, result.city);
    setAutofillValue(stateField, result.state);
    if (result.postalCode) {
      setAutofillValue(zipField, result.postalCode);
    }
  }

  function setAutofillValue(field, value) {
    if (!field || !value) return;
    const shouldOverwrite = !field.value || field.dataset.autofill === 'true';
    if (!shouldOverwrite) return;
    field.value = value;
    field.dataset.autofill = 'true';
  }

  function clearLocationAutofill() {
    [cityField, stateField].forEach((field) => {
      if (field && field.dataset.autofill === 'true') {
        field.value = '';
        delete field.dataset.autofill;
      }
    });
  }

  // Form submit
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    handleLeadSubmit();
  });

  function getAddressParts() {
    return {
      streetAddress: form.streetAddress ? form.streetAddress.value.trim() : '',
      aptSuite: form.aptSuite ? form.aptSuite.value.trim() : '',
      zipCode: form.zipCode ? form.zipCode.value.trim() : '',
      city: form.city ? form.city.value.trim() : '',
      state: form.state ? form.state.value.trim() : ''
    };
  }

  function buildPropertyAddress() {
    const { streetAddress, aptSuite, city, state, zipCode } = getAddressParts();
    const fullStreet = aptSuite ? `${streetAddress}, ${aptSuite}` : streetAddress;
    const cityState = [city, state].filter(Boolean).join(', ');
    const cityStateZip = [cityState, zipCode].filter(Boolean).join(' ').trim();
    return [fullStreet, cityStateZip].filter(Boolean).join(', ');
  }

  function validateForm() {
    clearErrors();
    let valid = true;

    const name = form.name.value.trim();
    const email = form.email.value.trim();
    const phone = form.phone.value.trim();
    const companyName = form.companyName.value.trim();
    const { streetAddress, zipCode, city, state } = getAddressParts();
    const serviceNeeded = form.serviceNeeded.value;
    const occupancyStatus = form.occupancyStatus ? form.occupancyStatus.value : '';
    const entryMethod = form.entryMethod ? form.entryMethod.value.trim() : '';
    const tenantName = form.tenantName ? form.tenantName.value.trim() : '';
    const tenantPhone = form.tenantPhone ? form.tenantPhone.value.trim() : '';
    const tenantEmail = form.tenantEmail ? form.tenantEmail.value.trim() : '';

    if (!name) { setError('name', 'Name is required.'); valid = false; }
    if (!email) { setError('email', 'Email is required.'); valid = false; }
    else if (!isValidEmail(email)) { setError('email', 'Please enter a valid email.'); valid = false; }
    if (!phone) { setError('phone', 'Phone is required.'); valid = false; }
    if (!companyName) { setError('companyName', 'Company name is required.'); valid = false; }
    if (!streetAddress) { setError('streetAddress', 'Street address is required.'); valid = false; }
    if (!city) { setError('city', 'City is required.'); valid = false; }
    if (!state) { setError('state', 'State is required.'); valid = false; }
    if (!zipCode) { setError('zipCode', 'ZIP code is required.'); valid = false; }
    if (!serviceNeeded) { setError('serviceNeeded', 'Please select a service.'); valid = false; }
    if (!occupancyStatus) { setError('occupancyStatus', 'Please select if property is vacant or occupied.'); valid = false; }

    if (occupancyStatus === 'vacant' && !entryMethod) {
      setError('entryMethod', 'Please provide entry instructions.');
      valid = false;
    }
    if (occupancyStatus === 'occupied') {
      if (!tenantName) { setError('tenantName', 'Tenant name is required.'); valid = false; }
      if (!tenantPhone) { setError('tenantPhone', 'Tenant phone is required.'); valid = false; }
    }

    return {
      valid,
      data: {
        role: 'client',
        name,
        email,
        phone,
        companyName,
        propertyAddress: buildPropertyAddress(),
        description: null,
        serviceNeeded,
        occupancyStatus,
        entryMethod: occupancyStatus === 'vacant' ? entryMethod : null,
        tenantName: occupancyStatus === 'occupied' ? tenantName : null,
        tenantPhone: occupancyStatus === 'occupied' ? tenantPhone : null,
        tenantEmail: occupancyStatus === 'occupied' ? tenantEmail : null
      }
    };
  }

  async function handleLeadSubmit() {
    errorBanner.classList.add('hidden');

    const { valid, data } = validateForm();
    if (!valid) return;

    const originalLabel = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting...';

    try {
      const response = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });

      if (!response.ok) throw new Error('Request failed');

      const result = await response.json();
      if (!result.success) throw new Error('Lead not accepted');

      form.reset();
      clearLocationAutofill();
      lastGeoLookupKey = '';
      // Reset occupancy UI
      occupancyBtns.forEach((b) => b.classList.remove('active'));
      vacantDetails?.classList.add('hidden');
      occupiedDetails?.classList.add('hidden');
      entryChips.forEach((c) => c.classList.remove('active'));

      formCard.classList.add('hidden');
      successCard.classList.remove('hidden');
    } catch (error) {
      errorBanner.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalLabel;
    }
  }

  function setError(fieldName, message) {
    const group = form.querySelector(`[data-field="${fieldName}"]`);
    if (!group) return;
    group.classList.add('has-error');
    const error = group.querySelector('.error');
    if (error) error.textContent = message;
  }

  function clearErrors() {
    form.querySelectorAll('.form-group').forEach((group) => {
      group.classList.remove('has-error');
      const error = group.querySelector('.error');
      if (error) error.textContent = '';
    });
  }

  function isValidEmail(email) {
    return /\S+@\S+\.\S+/.test(email);
  }
});
