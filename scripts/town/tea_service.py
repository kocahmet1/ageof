# Small glassware shared by both street-level exporters.
from unittest.mock import patch
from geo import PAINT, METAL

# At eye height the hexagonal cups of the map become small tea glasses.
# Keep the random draws of teatable unchanged so each guest keeps their seat.
def tea_service(mesh):
    cylinder = mesh.cyl
    def turn(p0, p1, radius, *args, **kwargs):
        x, y, z = p0
        if z == .735 and radius == .03:
            # Narrow waist, flared rim, dark surface and a spoon.
            mesh.lathe([(.022,0),(.029,.015),(.023,.043),(.024,.057),(.031,.085),(.028,.085),(.027,.079),(0,.079)],
                       x, y, .744, 18, (140,48,12), PAINT)
            mesh.lathe([(.030,.081),(.032,.089),(.030,.090),(.028,.081)],
                       x, y, .744, 18, (186,172,154), METAL)
            cylinder((x-.01,y,.82),(x+.031,y-.004,.872),.0026,(192,184,177),METAL,6)
        elif z == .732 and radius == .06:
            mesh.lathe([(.026,0),(.058,.012),(.057,.016),(.035,.010),(0,.01)],
                       x, y, .733, 18, (235,228,217), PAINT)
            mesh.lathe([(.046,.0135),(.050,.015)],x, y, .733, 18, (163,37,25), PAINT)
        else:
            cylinder(p0, p1, radius, *args, **kwargs)
    return patch.object(mesh, 'cyl', turn)
