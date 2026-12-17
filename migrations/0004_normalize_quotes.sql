-- Names are now compared with every kind of geresh and quote treated as one (normalizeName in shared/model.ts).
UPDATE OR IGNORE list_values SET normalized_name =
  replace(replace(replace(replace(replace(replace(replace(replace(replace(normalized_name,
    char(1523), ''''), char(8216), ''''), char(8217), ''''), char(96), ''''), char(180), ''''),
    char(1524), '"'), char(8220), '"'), char(8221), '"'), char(8222), '"');
