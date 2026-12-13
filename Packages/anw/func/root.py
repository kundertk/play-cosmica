# ---------------------------------------------------------------------------
# Cosmica - All rights reserved by NeuroJump Trademark 2018
# root.py
# Written by Chris Lewis
# ---------------------------------------------------------------------------
# This represents the root COSMICA class, common functions are stored 
# ---------------------------------------------------------------------------
import ast
import types
from . import funcs

class Root(object):
    """A COSMICA object contains generic COSMICA Methods."""
    def __init__(self, args):
        # The init is only used for testing and does not need to be called by child classes
        self.id = str()
        self.myInteger = int() # represent an integer
        self.myString = str() # represent a string
        self.myList = list()
        self.myFloat = float()
        self.defaultAttributes = ['id', 'myInteger', 'myString', 'myList']
        self.setAttributes(args)
        self.myDict = {} # represent a dictionary

    def clearAttribute(self, attr):
        """Clear an attribute if its a float"""
        myAttr = getattr(self, attr)
        if type(myAttr) == float:
            if myAttr < 1.0 and myAttr > 0.0:
                setattr(self, attr, 0.0)

    def setAttributes(self, args):
        """Update Attributes, args is a dictionary"""
        for atr in self.defaultAttributes:
            if atr in args:
                # convert atr to proper type
                objAttr = getattr(self, atr)
                myType = type(args[atr])
                if type(objAttr) == int and myType != int:
                    args[atr] = int(args[atr])
                elif type(objAttr) == str and myType != str:
                    args[atr] = str(args[atr])
                elif type(objAttr) == list and myType != list:
                    args[atr] = ast.literal_eval(args[atr])
                elif type(objAttr) == dict and myType != dict:
                    args[atr] = ast.literal_eval(args[atr])
                elif type(objAttr) == float and myType != float:
                    args[atr] = float(args[atr])
                setattr(self, atr, args[atr])
    
    def getMyInfoAsDict(self):
        """Return detailed information of this object in dictionary form"""
        dict = self.getSelectedAttr(list(self.defaultAttributes))
        return dict
    
    def getMyDictInfo(self, myChildDictName, childGetFunction='getMyInfoAsDict'):
        """Return a dict where key=myDict key, value= myDict object converted
        into a dict value
        getMyInfoAsDict is the normal function to return Dict of data, special
        child functions can return Dict data in a formatted way if required"""
        d = {}
        myDict = getattr(self, myChildDictName)
        for id, obj in myDict.items():
            childObjGetFunction = getattr(obj, childGetFunction)
            d[id] = childObjGetFunction()
        return d
                
    def getAttributes(self, convertToString = False):
        """Take a list of args as keys return a list of values"""
        d = self.__dict__
        list = []
        
        # loop through list given return values in proper format
        for item in self.defaultAttributes:
            if item in d:
                if convertToString:
                    list.append(str(d[item]))
                else:
                    list.append(d[item])
        return list
    
    def getSelectedAttr(self, listAttrNames):
        """Take a list of Attr names and return a dict of those attributes values with names as keys"""
        d = {}
        for item in listAttrNames:
            if item in self.__dict__:
                d[item] = self.__dict__[item]
        return d
    
    def getNextID(self, d):
        """Take the dict given and find the next available ID"""
        try:
            listOrdered = list(d.keys())
            listOrdered = funcs.sortStringList(listOrdered)
            lastID = int(listOrdered[-1])
            nextID = str(lastID + 1)
            for i in range(1,int(nextID)):
                if str(i) not in listOrdered:
                    return str(i)
            return nextID
        except:
            return '1'
