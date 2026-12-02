-- U.S. Census TIGERweb ACS25 internal points are city references.
-- Park agency GPS points identify specific places. Installation eligibility is unverified.
WITH census_places (name, latitude, longitude, source_id) AS (
    VALUES
        ('Pacifica', 37.6069701, -122.4828714, '0654806'),
        ('Half Moon Bay', 37.4672621, -122.4399169, '0631708'),
        ('Sausalito', 37.8583694, -122.4918436, '0670364'),
        ('San Mateo', 37.5603104, -122.3106003, '0668252'),
        ('Walnut Creek', 37.9026660, -122.0404790, '0683346'),
        ('Napa', 38.2971180, -122.3010083, '0650258')
), park_destinations (name, latitude, longitude, source, source_id, source_url) AS (
    VALUES
        ('Conservatory of Flowers, Golden Gate Park', 37.7725900, -122.4602200,
         'san-francisco-recreation-and-parks', '226',
         'https://sfrecpark.org/facilities/facility/details/conservatoryofflowers-226'),
        ('Bear Valley Visitor Center, Point Reyes', 38.0412, -122.8002,
         'national-park-service', 'pore-bear-valley-visitor-center',
         'https://www.nps.gov/pore/planyourvisit/directions_gps.htm'),
        ('Point Reyes Lighthouse', 37.9978, -123.0121,
         'national-park-service', 'pore-point-reyes-lighthouse',
         'https://www.nps.gov/pore/planyourvisit/directions_gps.htm'),
        ('Vollmer Peak Trailhead, Tilden Regional Park', 37.8822222, -122.2233333,
         'east-bay-regional-park-district', 'tilden-vollmer-peak-trailhead',
         'https://www.ebparks.org/sites/default/files/2015-trails-challenge-guidebook.pdf#page=62'),
        ('Canyon Meadow Staging Area, Redwood Regional Park', 37.8125000, -122.1358333,
         'east-bay-regional-park-district', 'redwood-canyon-meadow-staging-area',
         'https://www.ebparks.org/sites/default/files/2015-trails-challenge-guidebook.pdf#page=46'),
        ('Alvarado Staging Area, Wildcat Canyon Regional Park', 37.9519444, -122.3183333,
         'east-bay-regional-park-district', 'wildcat-canyon-alvarado-staging-area',
         'https://www.ebparks.org/sites/default/files/2015-trails-challenge-guidebook.pdf#page=64')
), places (name, latitude, longitude, source, source_id, source_url, point_kind) AS (
    SELECT name || ' (area reference)', latitude, longitude, 'us-census-tigerweb', source_id,
           'https://tigerweb.geo.census.gov/tigerwebmain/Files/acs26/tigerweb_acs26_incplace_2025_acs25_ca.html',
           'geographic_reference'
    FROM census_places
    UNION ALL
    SELECT name, latitude, longitude, source, source_id, source_url, 'specific_destination'
    FROM park_destinations
)
INSERT INTO signalscout.locations AS locations
    (name, location_type, coordinates, source, source_id, source_url, metadata)
SELECT name, 'destination', signalscout.make_location_point(latitude, longitude),
       source, source_id, source_url,
       jsonb_build_object('point_kind', point_kind, 'installation_verified', false)
FROM places
ON CONFLICT (source, source_id) DO UPDATE SET
    name = excluded.name,
    coordinates = excluded.coordinates,
    source_url = excluded.source_url,
    metadata = locations.metadata || excluded.metadata;
