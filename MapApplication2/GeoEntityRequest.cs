using System.ComponentModel.DataAnnotations;
using NetTopologySuite.Geometries;
using NetTopologySuite.IO;

namespace MapApplication2.Models
{
    public class GeoEntityRequest : IValidatableObject
    {
        [Required]
        [StringLength(100)]
        public string Name { get; set; } = string.Empty;

        [Required]
        [StringLength(100_000)]
        public string Wkt { get; set; } = string.Empty;

        public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
        {
            var geometry = ParseGeometry();
            string? error = geometry switch
            {
                null => "Wkt is not valid Well-Known Text.",
                not (Point or Polygon) => "Only Point and Polygon geometries are supported.",
                { IsEmpty: true } => "The geometry is empty.",
                { IsValid: false } => "The geometry is invalid. Check that its edges do not cross.",
                _ when !geometry.Coordinates.All(c => Math.Abs(c.X) <= 180 && Math.Abs(c.Y) <= 90)
                    => "Coordinates must be longitude/latitude values.",
                _ => null
            };

            if (error != null)
            {
                yield return new ValidationResult(error, new[] { nameof(Wkt) });
            }
        }

        public GeoEntity ToEntity(int id = 0) => new()
        {
            Id = id,
            Name = Name.Trim(),
            Type = ParseGeometry() is Polygon ? GeometryType.Polygon : GeometryType.Point,
            Wkt = Wkt.Trim()
        };

        private Geometry? ParseGeometry()
        {
            try
            {
                return new WKTReader().Read(Wkt);
            }
            catch (Exception ex) when (ex is ParseException or ArgumentException or FormatException)
            {
                return null;
            }
        }
    }
}
