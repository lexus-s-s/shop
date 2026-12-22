// Only descriptions supply these attributes. Each option must match at least one
// product in the selected category before it can appear in the sidebar.
type Options = Record<string, RegExp>
type Groups = Record<string, Options>

const colors: Options = {
  'Black': /\bblack\b/i, 'White': /\bwhite\b/i, 'Red': /\bred\b/i,
  'Green': /\bgreen\b/i, 'Blue': /\bblue\b/i, 'Yellow': /\byellow\b/i,
  'Gray': /\bgr[ae]y\b/i, 'Brown': /\bbrown\b/i,
  'Gold': /\bgold(en)?\b/i, 'Silver': /\bsilver\b/i,
  'Plum': /\bplum\b/i, Starlight: /\bstarlight\b/i,
}

const techBrands: Options = {
  Apple: /\b(Apple|iPhone|iPad|MacBook)\b/i, Samsung: /Samsung/i,
  Asus: /\bAsus\b/i, Huawei: /Huawei/i, Lenovo: /Lenovo/i, Dell: /\bDell\b/i,
  Oppo: /\bOppo\b/i, Realme: /Realme/i, Vivo: /\bVivo\b/i,
}

const watches: Groups = {
  'Brand': { Rolex: /Rolex/i, Longines: /Longines/i, IWC: /\bIWC\b/i },
  'Features': {
    'Date display': /date (window|complication)/i, 'Moon phase': /moon ?phase/i,
    'Water resistance': /water resistance/i, 'Leather strap': /leather strap/i,
    'Automatic movement': /automatic movement/i, 'Steel case': /steel case/i,
    'Gold plating': /gold-plated/i, 'Everyday wear': /everyday/i,
  },
  'Color': colors,
}

const categories: Record<string, Groups> = {
  laptops: {
    'Brand': techBrands,
    'Display': {
      Retina: /Retina/i, 'Dual screens': /dual screens?/i, 'Touchscreen': /touchscreen/i,
      InfinityEdge: /InfinityEdge/i, '14 inches': /14 inch/i,
    },
    'Features': {
      '2-in-1 convertible': /2-in-1/i, 'Apple M1 Pro': /M1 Pro/i,
      'Slim design': /\bslim\b/i, 'Compact': /compact/i, 'Space Grey': /space grey/i,
    },
  },
  smartphones: {
    'Brand': techBrands,
    'Display': {
      OLED: /\bOLED\b/i, AMOLED: /AMOLED/i, 'Infinity Display': /Infinity Display/i,
      'Bezel-less': /bezel-less/i, 'Notch display': /notch display/i, 'High resolution': /high-resolution display/i,
    },
    'Capabilities': {
      'Face ID': /Face ID/i, 'Fingerprint sensor': /fingerprint sensor/i,
      'Camera': /camera/i, 'Dual camera': /dual-camera/i, 'Selfies': /selfies/i,
    },
    'Market segment': { 'Budget': /budget-friendly/i, 'Mid-range': /mid-range/i, 'Flagship': /flagship/i },
  },
  tablets: {
    'Brand': techBrands, 'Color': colors,
    'Features': { Android: /Android/i, Retina: /Retina/i, AMOLED: /AMOLED/i, 'S Pen': /S Pen/i, 'A-series': /A-series/i },
  },
  'mobile-accessories': {
    'Use': {
      'Audio': /speaker|headphones|earphones|airpods/i, 'Charging': /charger|battery pack/i,
      'Photography': /monopod|selfie lamp|camera pedestal/i, 'Phone protection': /silicone case/i,
      'Smartwatches': /smartwatch/i,
    },
    'Brand': { Apple: /\bApple\b/i, Amazon: /Amazon/i, Beats: /\bBeats\b/i },
    'Technology': {
      MagSafe: /MagSafe/i, Alexa: /Alexa/i, Siri: /Siri/i, 'Wireless': /wireless/i,
      'Noise cancellation': /noise cancellation/i, 'Fast charging': /fast and efficient charging/i,
    },
    'Color': colors,
  },
  'mens-watches': watches,
  'womens-watches': watches,
  'mens-shirts': {
    'Pattern and cut': { 'Check': /check|plaid/i, 'Logo': /logo/i, 'Short sleeves': /short sleeve/i },
    'Style': { 'Casual': /casual/i, 'Semi-formal': /semi-formal/i, 'Gaming': /gaming/i },
    'Color': colors,
  },
  'mens-shoes': {
    'Brand': { Nike: /Nike/i, Puma: /Puma/i },
    'Use': { 'Basketball': /basketball/i, 'Baseball': /baseball/i, 'Sports': /sports/i, 'Everyday wear': /casual/i },
    'Color': colors,
  },
  'womens-shoes': {
    'Type and style': {
      'Heels': /heel shoes/i, 'Slippers': /slipper/i, 'Casual wear': /casual|everyday/i,
      'Special occasions': /formal|special occasions|party/i,
    },
    'Color': colors, 'Brand': { 'Calvin Klein': /Calvin Klein/i, Pampi: /Pampi/i },
  },
  'womens-bags': {
    'Type': { 'Backpack': /backpack/i, 'Handbag': /handbag|\bbag\b/i },
    'Features': { 'Faux leather': /faux leather/i, 'Leather bag': /leather bag/i, 'Multiple compartments': /multiple compartments/i },
    'Brand': { Heshe: /Heshe/i, Prada: /Prada/i }, 'Color': colors,
  },
  'womens-dresses': {
    'Cut': { 'Evening gown': /gown/i, 'Corset': /corset/i, 'Skirt': /skirt/i, 'Suit': /suit/i, 'Polka dots': /pea pattern/i },
    'Color': colors,
  },
  tops: {
    'Features': { 'Summer': /summer/i, 'Short': /short/i, 'Tartan': /tartan/i, 'Fall and winter': /fall and winter/i },
    'Color': colors,
  },
  'womens-jewellery': {
    'Design': { 'Crystal': /crystal/i, 'Oval': /oval/i, 'Tropical motif': /tropical/i }, 'Color': colors,
  },
  sunglasses: {
    'Lenses': { 'UV protection': /\bUV\b/i, 'Tinted lenses': /tinted lenses/i },
    'Style': { 'Classic': /classic/i, 'Party': /party/i }, 'Color': colors,
  },
  beauty: {
    'Application area': { 'Eyes': /lashes|eyeshadow/i, 'Face': /powder/i, 'Lips': /lips/i, 'Nails': /nail/i },
    'Effect': { 'Matte': /matte/i, 'Glossy': /glossy/i, 'Long-lasting': /long-lasting/i, 'Volume': /volumizing/i, 'Quick-drying': /quick-drying/i },
    'Color': colors,
  },
  fragrances: {
    'Brand': { 'Calvin Klein': /Calvin Klein/i, Chanel: /Chanel/i, Dior: /Dior/i, 'Dolce & Gabbana': /Dolce & Gabbana/i, Gucci: /Gucci/i },
    'Fragrance notes': {
      'Rose': /\brose\b/i, 'Jasmine': /jasmine/i, 'Grapefruit': /grapefruit/i, 'Sandalwood': /sandalwood/i,
      'Ylang-ylang': /ylang-ylang/i, 'Mango': /mango/i, 'Tuberose': /tuberose/i, 'Blonde woods': /blonde woods/i,
    },
    'Fragrance profile': { 'Fresh': /fresh/i, 'Floral': /floral/i, 'Fruity': /fruity/i, 'Unisex': /unisex/i },
  },
  'skin-care': {
    'Brand': { Attitude: /Attitude/i, Olay: /Olay/i, Vaseline: /Vaseline/i },
    'Body area': { 'Hands': /hand soap/i, 'Body': /body/i, 'Face': /face/i },
    'Benefit': { 'Cleansing': /cleanse|wash/i, 'Moisturizing': /moistur/i, 'Nourishing': /nourish/i },
  },
  furniture: {
    'Room': { 'Bedroom': /bedroom/i, 'Living room': /living room/i, 'Office': /office/i, 'Bathroom': /bathroom/i },
    'Features': { 'Wood': /wooden|cherry/i, 'Storage space': /storage/i, 'Mirror': /mirror/i, 'Ergonomic design': /ergonomic/i },
  },
  'home-decoration': {
    'Use': { 'Lighting': /lighting/i, 'Photo display': /photo/i, 'Plants and planters': /plant/i, 'Hanging decor': /swing/i },
  },
  'kitchen-accessories': {
    'Use': {
      'Cooking': /stove|wok|oven|\bpan\b|pot with|frying|flipping/i, 'Food preparation': /blender|slicer|knife|grater|peeler|chopping/i,
      'Storage': /storage|organizing|organizer|lunch box/i, 'Drinks': /beverages|squeezer|ice cube/i,
      'Serving': /serving|dining/i, 'Baking': /rolling pin|whisk/i, 'Straining': /sieve|strainer/i,
    },
    'Material': { 'Bamboo': /bamboo/i, 'Wood': /wooden/i, 'Steel': /steel/i, 'Aluminum': /aluminium/i, 'Glass': /glass/i },
    'Color': colors,
  },
  groceries: {
    'Product type': {
      'Fruit and berries': /apples|kiwi|lemons|berries/i, 'Vegetables': /pepper|potatoes|onions|cucumbers/i,
      'Meat and fish': /beef|chicken|fish steak/i, 'Pet supplies': /cat food|dog food/i,
      'Drinks': /juice|coffee|soft drinks|bottled water/i, 'Dairy and eggs': /milk|ice cream|eggs/i,
      'Pantry': /oil|rice|honey/i, 'Sports nutrition': /protein powder/i, 'Personal care': /tissue paper/i,
    },
  },
  vehicle: {
    'Body style': { 'Sedan': /sedan/i, 'Hatchback': /hatchback/i, 'SUV': /SUV/i, 'Minivan': /minivan/i },
    'Features': { 'Rear-wheel drive': /RWD|rear-wheel drive/i, 'Family use': /family/i, 'City driving': /urban/i },
  },
  motorcycle: {
    'Type': { 'Sport bike': /sportbike/i, 'Scooter': /scooter/i, 'Racing': /racing/i, 'All-purpose': /versatile/i },
    'Features': { 'Fuel efficiency': /fuel-efficient/i, 'Aerodynamic design': /aerodynamic/i, 'Urban use': /urban/i },
  },
  'sports-accessories': {
    'Sport': {
      'American football': /American football/i, 'Soccer': /soccer/i, 'Baseball': /baseball/i,
      'Basketball': /basketball/i, 'Cricket': /cricket/i, 'Badminton': /badminton/i,
      'Golf': /golf/i, 'Tennis': /tennis/i, 'Volleyball': /volleyball/i,
    },
    'Equipment': { 'Ball': /\bball\b/i, 'Bat': /\bbat\b/i, 'Protective gear': /protective/i, 'Racket': /racket/i },
    'Material': { 'Leather': /leather/i, 'Wood': /wood/i, 'Metal': /metal/i, 'Feather': /feathers/i },
  },
}

export function descriptionFilters(slug: string, descriptions: string[]) {
  return Object.entries(categories[slug] ?? {}).map(([group, options]) => ({
    group,
    options: Object.entries(options).filter(([, pattern]) => descriptions.some(text => pattern.test(text))),
  })).filter(({ options }) => options.length > 0)
}
