require('dotenv').config();
const express = require('express');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');
const zipcodes = require('zipcodes');

const app = express();
const PORT = process.env.PORT || 3000;

const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE) {
  console.warn('Warning: SUPABASE_URL or SUPABASE_SERVICE_ROLE is not set. /api/leads will fail.');
}
if (!process.env.GOOGLE_MAPS_API_KEY) {
  console.warn('Warning: GOOGLE_MAPS_API_KEY is not set. Location lookup will use OpenAI if configured.');
}
if (!SUPABASE_ANON_KEY) {
  console.warn('Warning: SUPABASE_ANON_KEY is not set. Admin authentication will not work.');
}

const supabase = createClient(
  process.env.SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE || ''
);

const SERVICE_OPTIONS = [
  // Plumbing
  'Plumbing Diagnostic',
  'Toilet Clog Removal',
  'Drain Clog Clearing',
  'Leak Stop / Emergency Water Shutoff',
  'Water Heater Diagnostic',
  // Electrical
  'Electrical Diagnostic',
  'Outlet or Switch Replacement',
  'Smoke or CO Detector Replacement',
  'GFCI Outlet Test & Replacement',
  // HVAC
  'HVAC Diagnostic',
  'Thermostat Replacement',
  'HVAC Filter Replacement',
  // Appliances
  'Appliance Diagnostic',
  'Garbage Disposal Jam',
  'Dishwasher Not Draining / Leak Check',
  // Doors & Security
  'Lock Rekey or Lock Repair',
  'Door Adjustment / Alignment',
  'Deadbolt Installation',
  // General Services
  'Caulking Repair',
  'Pest Control Visit',
  'Handyman - 1 Hour',
  'Repair Bid / Estimate'
];

// Service descriptions for tooltips
const SERVICE_DESCRIPTIONS = {
  'Plumbing Diagnostic': {
    bestFor: 'Identifying the source of leaks, clogs, or water pressure issues',
    description: 'A professional assessment to diagnose plumbing problems and recommend the appropriate repair'
  },
  'Toilet Clog Removal': {
    bestFor: 'Stubborn clogs that a plunger can\'t clear',
    description: 'Professional clearing of toilet blockages using specialized tools'
  },
  'Drain Clog Clearing': {
    bestFor: 'Slow or blocked drains in sinks, showers, or tubs',
    description: 'Clearing of drain blockages to restore proper water flow'
  },
  'Leak Stop / Emergency Water Shutoff': {
    bestFor: 'Active leaks or situations requiring immediate water shutoff',
    description: 'Emergency response to stop water flow and prevent further damage'
  },
  'Water Heater Diagnostic': {
    bestFor: 'No hot water, inconsistent temperature, or unusual noises',
    description: 'Assessment of water heater issues to determine repair or replacement needs'
  },
  'Electrical Diagnostic': {
    bestFor: 'Circuit issues, flickering lights, or electrical troubleshooting',
    description: 'Professional evaluation of electrical problems to identify root causes'
  },
  'Outlet or Switch Replacement': {
    bestFor: 'Non-working outlets, damaged switches, or upgrade needs',
    description: 'Replacement of faulty or outdated electrical outlets and switches'
  },
  'Smoke or CO Detector Replacement': {
    bestFor: 'Expired, malfunctioning, or missing detectors',
    description: 'Installation of new smoke or carbon monoxide detectors for safety compliance'
  },
  'GFCI Outlet Test & Replacement': {
    bestFor: 'Kitchen, bathroom, or outdoor outlets requiring GFCI protection',
    description: 'Testing and replacement of ground fault circuit interrupter outlets'
  },
  'HVAC Diagnostic': {
    bestFor: 'Heating or cooling not working properly',
    description: 'Assessment of HVAC system issues to determine repair needs'
  },
  'Thermostat Replacement': {
    bestFor: 'Upgrading to smart thermostat or replacing faulty unit',
    description: 'Removal of old thermostat and installation of new unit'
  },
  'HVAC Filter Replacement': {
    bestFor: 'Regular maintenance or restricted airflow',
    description: 'Replacement of HVAC air filters to maintain system efficiency'
  },
  'Appliance Diagnostic': {
    bestFor: 'Appliance not working or performing poorly',
    description: 'Professional assessment of appliance issues and repair recommendations'
  },
  'Garbage Disposal Jam': {
    bestFor: 'Disposal not running, humming, or making grinding noises',
    description: 'Clearing jams and restoring garbage disposal function'
  },
  'Dishwasher Not Draining / Leak Check': {
    bestFor: 'Standing water in dishwasher or visible leaks',
    description: 'Diagnosis and repair of dishwasher drainage or leak issues'
  },
  'Lock Rekey or Lock Repair': {
    bestFor: 'New tenant move-in, lost keys, or sticky locks',
    description: 'Rekeying existing locks or repairing lock mechanisms'
  },
  'Door Adjustment / Alignment': {
    bestFor: 'Doors that stick, don\'t latch, or have gaps',
    description: 'Adjustment of door hinges, strikes, and frames for proper operation'
  },
  'Deadbolt Installation': {
    bestFor: 'Adding security or replacing damaged deadbolt',
    description: 'Professional installation of new deadbolt lock'
  },
  'Caulking Repair': {
    bestFor: 'Cracked or missing caulk around tubs, showers, or windows',
    description: 'Removal of old caulk and application of new sealant'
  },
  'Pest Control Visit': {
    bestFor: 'Insect or rodent activity in or around property',
    description: 'Professional pest treatment and prevention service'
  },
  'Handyman - 1 Hour': {
    bestFor: 'Small repairs, installations, or general maintenance tasks',
    description: 'One hour of general handyman service for various property needs'
  },
  'Repair Bid / Estimate': {
    bestFor: 'Large projects requiring detailed scope and pricing',
    description: 'On-site assessment and written estimate for repair work. Fee credited if repair proceeds.'
  }
};


function getAddressComponent(components, type, useShortName = false) {
  const match = components.find((component) => component.types?.includes(type));
  if (!match) return '';
  return useShortName ? match.short_name : match.long_name;
}

function parseGeocodeResult(result) {
  const components = Array.isArray(result?.address_components) ? result.address_components : [];
  const city =
    getAddressComponent(components, 'locality') ||
    getAddressComponent(components, 'postal_town') ||
    getAddressComponent(components, 'administrative_area_level_3') ||
    getAddressComponent(components, 'sublocality') ||
    getAddressComponent(components, 'neighborhood');
  const state = getAddressComponent(components, 'administrative_area_level_1', true);
  const country = getAddressComponent(components, 'country');
  const postalCode = getAddressComponent(components, 'postal_code');
  return { city, state, country, postalCode };
}

function parseOpenAiZipResponse(content) {
  if (!content) return null;
  let parsed = null;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    const match = content.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        parsed = JSON.parse(match[0]);
      } catch (innerError) {
        parsed = null;
      }
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const city = String(parsed.city || '').trim();
  const state = String(parsed.state || '').trim();
  const country = String(parsed.country || '').trim();
  const postalCode = String(parsed.postalCode || parsed.postal_code || '').trim();
  if (!city && !state && !country && !postalCode) return null;
  return { city, state, country, postalCode };
}

async function lookupZipWithOpenAi({ zip, city, state, country }) {
  if (!process.env.OPENAI_API_KEY) return null;
  const userPrompt = [
    `Postal code: ${zip || ''}`,
    `City (if known): ${city || ''}`,
    `State/region (if known): ${state || ''}`,
    `Country (if known): ${country || ''}`
  ].join('\n');

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0,
      messages: [
        {
          role: 'system',
          content:
            'Return JSON only in this format: {"city":"","state":"","country":"","postalCode":""}.' +
            ' If you are not confident, return empty strings. Use state abbreviations when applicable.'
        },
        {
          role: 'user',
          content: userPrompt
        }
      ]
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('OpenAI zip lookup failed', errorText);
    return null;
  }

  const data = await response.json();
  const rawContent = data?.choices?.[0]?.message?.content?.trim() || '';
  return parseOpenAiZipResponse(rawContent);
}

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

function parseCookies(req) {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return {};
  return cookieHeader.split(';').reduce((acc, part) => {
    const [key, value] = part.trim().split('=');
    acc[key] = decodeURIComponent(value || '');
    return acc;
  }, {});
}

async function verifySupabaseSession(req) {
  const cookies = parseCookies(req);
  const accessToken = cookies['sb-access-token'];

  if (!accessToken) return null;

  try {
    const { data: { user }, error } = await supabase.auth.getUser(accessToken);
    if (error || !user) return null;
    return user;
  } catch (err) {
    console.error('Session verification error:', err);
    return null;
  }
}

function clearAuthCookies(res) {
  res.setHeader('Set-Cookie', [
    'sb-access-token=; Path=/; Max-Age=0; SameSite=Lax; Secure',
    'sb-refresh-token=; Path=/; Max-Age=0; SameSite=Lax; Secure'
  ]);
}

async function requireAuth(req, res, next) {
  const user = await verifySupabaseSession(req);
  if (user) {
    req.adminUser = user.email;
    return next();
  }
  clearAuthCookies(res);
  return res.redirect('/admin/login');
}

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'ad.html'));
});

app.get('/form', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/api/supabase-config', (_req, res) => {
  res.json({
    url: process.env.SUPABASE_URL || '',
    anonKey: SUPABASE_ANON_KEY
  });
});

app.post('/api/reverse-geocode', async (req, res) => {
  const { lat, lng } = req.body || {};

  if (!lat || !lng) {
    return res.status(400).json({ success: false, message: 'Missing coordinates' });
  }

  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ success: false, message: 'Geocoding not configured' });
  }

  try {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${apiKey}`;
    const response = await fetch(url);
    const data = await response.json();

    if (data.status !== 'OK' || !data.results || !data.results[0]) {
      return res.json({ success: false, message: 'Location not found' });
    }

    const components = data.results[0].address_components;
    let city = '';
    let state = '';
    let zip = '';

    for (const comp of components) {
      if (comp.types.includes('locality')) city = comp.long_name;
      if (!city && comp.types.includes('sublocality_level_1')) city = comp.long_name;
      if (!city && comp.types.includes('administrative_area_level_2')) city = comp.long_name;
      if (comp.types.includes('administrative_area_level_1')) state = comp.short_name;
      if (comp.types.includes('postal_code')) zip = comp.long_name;
    }

    return res.json({
      success: true,
      city,
      state,
      zip
    });
  } catch (err) {
    console.error('Reverse geocode error:', err);
    return res.status(500).json({ success: false, message: 'Geocoding failed' });
  }
});

app.get('/admin/login', async (req, res) => {
  if (req.query.logout) {
    clearAuthCookies(res);
    return res.sendFile(path.join(__dirname, 'public', 'admin-login.html'));
  }
  const user = await verifySupabaseSession(req);
  if (user) {
    return res.redirect('/admin');
  }
  clearAuthCookies(res);
  res.sendFile(path.join(__dirname, 'public', 'admin-login.html'));
});

app.get('/admin/logout', (_req, res) => {
  clearAuthCookies(res);
  res.redirect('/admin/login?logout=1');
});

app.post('/api/leads', async (req, res) => {
  const {
    role,
    name,
    email,
    phone,
    companyName,
    propertyAddress,
    description,
    serviceNeeded,
    occupancyStatus,
    entryMethod,
    tenantName,
    tenantPhone,
    tenantEmail
  } = req.body || {};

  if (!name || !phone) {
    return res.status(400).json({
      success: false,
      message: 'Missing required fields'
    });
  }

  const lead = {
    role,
    name,
    email,
    phone,
    companyname: companyName || null,
    propertyaddress: propertyAddress || null,
    description: description || null,
    serviceneeded: serviceNeeded || null,
    occupancy_status: occupancyStatus || null,
    entry_method: entryMethod || null,
    tenant_name: tenantName || null,
    tenant_phone: tenantPhone || null,
    tenant_email: tenantEmail || null
  };

  try {
    const { data, error } = await supabase.from('simple_leads').insert([lead]).select('id, created_at').single();
    if (error) {
      console.error('Failed to insert lead', error);
      return res.status(500).json({ success: false, message: 'Server error' });
    }

    console.log('New lead:', { id: data?.id, ...lead });
    return res.json({
      success: true,
      message: 'Lead captured',
      id: data?.id
    });
  } catch (err) {
    console.error('Supabase insert error', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.get('/api/service-descriptions', (_req, res) => {
  res.json({ success: true, descriptions: SERVICE_DESCRIPTIONS });
});

app.get('/api/maps-config', (req, res) => {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY || '';
  res.json({ apiKey });
});

app.post('/api/lookup-zipcode', async (req, res) => {
  const { street, city, state } = req.body || {};

  if (!street || !city || !state) {
    return res.status(400).json({ success: false, message: 'Street, city, and state are required' });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(500).json({ success: false, message: 'AI not configured' });
  }

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: 'You are a US ZIP code lookup assistant. Given a street address, city, and state, return ONLY the 5-digit ZIP code. Return just the ZIP code number, nothing else. If you cannot determine the ZIP code, return "unknown".'
          },
          {
            role: 'user',
            content: `What is the ZIP code for: ${street}, ${city}, ${state}`
          }
        ]
      })
    });

    if (!response.ok) {
      throw new Error('OpenAI request failed');
    }

    const data = await response.json();
    const zipCode = data.choices?.[0]?.message?.content?.trim() || '';

    if (/^\d{5}$/.test(zipCode)) {
      return res.json({ success: true, zipCode });
    }

    return res.json({ success: false, message: 'Could not determine ZIP code' });
  } catch (error) {
    console.error('ZIP lookup error:', error);
    return res.status(500).json({ success: false, message: 'Lookup failed' });
  }
});

app.post('/api/geocode', async (req, res) => {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY);

  const zip = String(req.body?.zip || '').trim();
  const street = String(req.body?.street || '').trim();
  const city = String(req.body?.city || '').trim();
  const state = String(req.body?.state || '').trim();
  const country = String(req.body?.country || '').trim();

  if (!zip && !street) {
    return res.status(400).json({ success: false, message: 'ZIP code or street is required' });
  }

  const normalizedZip = zip.replace(/\s+/g, '').split('-')[0];
  if (normalizedZip) {
    const lookup = zipcodes.lookup(normalizedZip);
    if (lookup && lookup.city && lookup.state) {
      return res.json({
        success: true,
        city: lookup.city,
        state: lookup.state,
        postalCode: lookup.zip || normalizedZip
      });
    }
  }

  if (!apiKey && !hasOpenAi) {
    return res.status(500).json({ success: false, message: 'No location provider configured' });
  }

  if (apiKey) {
    const addressParts = [street, zip, city, state, country].filter(Boolean).join(' ');
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.searchParams.set('address', addressParts);
    url.searchParams.set('key', apiKey);

    try {
      const response = await fetch(url.toString());
      if (response.ok) {
        const data = await response.json();
        if (data.status === 'OK' && Array.isArray(data.results) && data.results.length) {
          const result = data.results[0];
          const parsed = parseGeocodeResult(result);
          return res.json({
            success: true,
            ...parsed,
            formatted: result.formatted_address || '',
            location: result.geometry?.location || null
          });
        }
      } else {
        const errorText = await response.text();
        console.error('Geocode request failed', errorText);
      }
    } catch (err) {
      console.error('Geocode error', err);
    }
  }

  if (hasOpenAi) {
    try {
      const aiResult = await lookupZipWithOpenAi({ zip, city, state, country });
      if (aiResult) {
        return res.json({ success: true, ...aiResult });
      }
    } catch (err) {
      console.error('OpenAI zip lookup error', err);
    }
  }

  return res.json({ success: false, message: 'No match found' });
});


app.get('/api/admin/leads', requireAuth, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('simple_leads')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      console.error('Failed to read leads', error);
      return res.status(500).json({ success: false, message: 'Server error' });
    }
    res.json({ success: true, data });
  } catch (err) {
    console.error('Supabase read error', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.get('/admin', requireAuth, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('simple_leads')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      console.error('Failed to read leads', error);
      return res.status(500).send('Server error');
    }
    res.send(renderAdminPage(data || [], req.adminUser || 'Admin'));
  } catch (err) {
    console.error('Supabase read error', err);
    res.status(500).send('Server error');
  }
});

// Only listen when running locally (not on Vercel)
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`United Field Services simple lead capture running at http://localhost:${PORT}`);
  });
}

// Export for Vercel serverless
module.exports = app;

function renderAdminPage(leads, signedInUser) {
  const total = leads.length;

  const leadCards =
    leads.length === 0
      ? `<div class="no-leads">No leads captured yet.</div>`
      : leads
          .map((lead) => {
            const primaryService = lead.serviceneeded || '\u2014';
            const description = lead.description || '\u2014';

            const occupancyStatus = lead.occupancy_status || '';
            const entryMethod = lead.entry_method || '';
            const tenantName = lead.tenant_name || '';
            const tenantPhone = lead.tenant_phone || '';
            const tenantEmail = lead.tenant_email || '';
            const propertyAddress = lead.propertyaddress || '\u2014';

            const occupancyBadge = occupancyStatus === 'vacant'
              ? '<span class="badge vacant">Vacant</span>'
              : occupancyStatus === 'occupied'
              ? '<span class="badge occupied">Occupied</span>'
              : '';

            return `
              <div class="lead-card" data-role="${lead.role}">
                <div class="lead-card-header">
                  <div class="lead-card-title">
                    <h3>${escapeHtml(lead.name || 'Unknown')}</h3>
                    ${occupancyBadge}
                  </div>
                </div>

                <div class="lead-card-meta">
                  <span>${escapeHtml(lead.companyname || '')}</span>
                  <span class="muted">${escapeHtml(lead.created_at || '')}</span>
                </div>

                <div class="lead-card-grid">
                  <div class="lead-card-section">
                    <div class="lead-card-label">Contact</div>
                    <div class="lead-card-value">${escapeHtml(lead.email || '')}</div>
                    <div class="lead-card-value">${escapeHtml(lead.phone || '')}</div>
                  </div>
                  <div class="lead-card-section">
                    <div class="lead-card-label">Service</div>
                    <div class="lead-card-value">${escapeHtml(primaryService)}</div>
                  </div>
                </div>

                <div class="lead-card-section">
                  <div class="lead-card-label">Property Address</div>
                  <div class="lead-card-value">${escapeHtml(propertyAddress)}</div>
                </div>

                <div class="lead-card-section">
                  <div class="lead-card-label">Description</div>
                  <div class="lead-card-value lead-card-description">${escapeHtml(description)}</div>
                </div>

                ${occupancyStatus === 'vacant' && entryMethod ? `
                <div class="lead-card-section highlight">
                  <div class="lead-card-label">Entry Method</div>
                  <div class="lead-card-value">${escapeHtml(entryMethod)}</div>
                </div>
                ` : ''}

                ${occupancyStatus === 'occupied' && tenantName ? `
                <div class="lead-card-section highlight">
                  <div class="lead-card-label">Tenant Contact</div>
                  <div class="lead-card-value">${escapeHtml(tenantName)}</div>
                  <div class="lead-card-value">${escapeHtml(tenantPhone)}${tenantEmail ? ` \u2022 ${escapeHtml(tenantEmail)}` : ''}</div>
                </div>
                ` : ''}
              </div>
            `;
          })
          .join('');

  return `<!DOCTYPE html>
  <html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>United Field Services | Admin</title>
    <link rel="icon" type="image/jpeg" href="/united_field_services_inc_logo.jpeg">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Work+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/styles.css">
  </head>
  <body>
    <header class="top-bar">
      <a class="brand brand-link" href="/">
        <img src="/united_field_services_inc_logo.jpeg" alt="United Field Services logo" class="brand-logo">
        <span class="brand-name">United Field Services Admin</span>
      </a>
      <div class="top-actions">
        <a class="admin-link" href="/form">Back to form</a>
        <a class="admin-link" href="/admin/logout">Log out</a>
        <span class="divider"></span>
        <span class="contact">Signed in as <strong>${escapeHtml(signedInUser)}</strong></span>
      </div>
    </header>
    <main class="page">
      <section class="card">
        <div class="progress">Leads Overview</div>
        <h1>Lead inbox</h1>
        <p class="subtitle">Monitoring lead submissions.</p>
        <div class="admin-stats">
          <div class="stat">
            <div class="label">Total leads</div>
            <div class="value">${total}</div>
          </div>
        </div>
        <div class="leads-grid">
          ${leadCards}
        </div>
      </section>
    </main>
    <style>
      .leads-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(380px, 1fr));
        gap: 16px;
        margin-top: 16px;
      }

      .no-leads {
        text-align: center;
        color: #757575;
        padding: 40px;
        grid-column: 1 / -1;
      }

      .lead-card {
        background: #fff;
        border: 1px solid var(--border);
        border-radius: var(--radius-panel);
        padding: 16px;
        transition: box-shadow 0.2s ease, transform 0.2s ease;
      }

      .lead-card:hover {
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
        transform: translateY(-2px);
      }

      .lead-card-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        margin-bottom: 8px;
      }

      .lead-card-title {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .lead-card-title h3 {
        margin: 0;
        font-size: 16px;
        font-weight: 600;
        color: var(--text);
      }

      .lead-card-meta {
        display: flex;
        justify-content: space-between;
        font-size: 12px;
        color: var(--muted);
        margin-bottom: 12px;
        padding-bottom: 12px;
        border-bottom: 1px solid var(--border);
      }

      .lead-card-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        margin-bottom: 12px;
      }

      .lead-card-section {
        margin-bottom: 10px;
      }

      .lead-card-section.highlight {
        background: #f8f9fa;
        padding: 10px;
        border-radius: 6px;
        border-left: 3px solid var(--primary);
      }

      .lead-card-label {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--muted);
        margin-bottom: 4px;
      }

      .lead-card-value {
        font-size: 13px;
        color: var(--text);
        word-break: break-word;
      }

      .lead-card-description {
        max-height: 60px;
        overflow: hidden;
        text-overflow: ellipsis;
        display: -webkit-box;
        -webkit-line-clamp: 3;
        -webkit-box-orient: vertical;
      }

      .badge.vacant {
        background: #e8f5e9;
        color: #2e7d32;
      }

      .badge.occupied {
        background: #fff3e0;
        color: #e65100;
      }

      @media (max-width: 720px) {
        .leads-grid {
          grid-template-columns: 1fr;
        }

        .lead-card-grid {
          grid-template-columns: 1fr;
        }
      }
    </style>
  </body>
  </html>`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

